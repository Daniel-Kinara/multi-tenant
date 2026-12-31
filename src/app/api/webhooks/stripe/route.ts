import { and, eq, sql } from "drizzle-orm";
import Stripe from "stripe";
import { NextRequest, NextResponse } from "next/server";

import { booking, paymentEvent } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { getStripe } from "@/lib/payments";
import { recordRefund } from "@/lib/payment-ledger";
import { enqueueTenantEvent } from "@/lib/outbox";
import { withTenant } from "@/lib/tenant-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ConfirmOutcome = { duplicate: boolean; confirmed: boolean; shouldRefund: boolean; reference?: string; version?: number };

export async function POST(request: NextRequest): Promise<NextResponse> {
  const env = getEnv();
  if (!env.STRIPE_WEBHOOK_SECRET) return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature." }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(await request.text(), signature, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
  }

  if (event.type === "payment_intent.succeeded") {
    const intent = event.data.object as Stripe.PaymentIntent;
    const organizationId = intent.metadata.organizationId;
    const bookingId = intent.metadata.bookingId;
    if (!organizationId || !bookingId) return NextResponse.json({ received: true });

    const outcome = await withTenant(organizationId, async (transaction): Promise<ConfirmOutcome> => {
      await transaction.execute(sql`select id from booking where id = ${bookingId} and organization_id = ${organizationId} for update`);
      const [item] = await transaction.select().from(booking)
        .where(and(eq(booking.organizationId, organizationId), eq(booking.id, bookingId))).limit(1);
      if (!item) return { duplicate: true, confirmed: false, shouldRefund: true };

      const [duplicate] = await transaction.insert(paymentEvent).values({
        organizationId,
        bookingId,
        provider: "STRIPE",
        providerEventId: event.id,
        paymentIntentId: intent.id,
        eventType: event.type,
        amountMinor: intent.amount_received,
        currency: intent.currency.toUpperCase(),
      }).onConflictDoNothing().returning({ id: paymentEvent.id });
      if (!duplicate) return { duplicate: true, confirmed: false, shouldRefund: item.status !== "CONFIRMED" && item.depositStatus !== "REFUNDED" };

      if (intent.amount_received !== item.depositAmountMinor || intent.currency.toUpperCase() !== item.currency) {
        logger.error({ bookingId, eventId: event.id, expectedAmount: item.depositAmountMinor, actualAmount: intent.amount_received }, "Stripe payment amount does not match booking deposit");
        await transaction.update(booking).set({ status: "EXPIRED", cancellationReason: "Payment amount mismatch", updatedAt: new Date(), version: item.version + 1 }).where(eq(booking.id, item.id));
        return { duplicate: false, confirmed: false, shouldRefund: true };
      }

      const currentAndUnexpired = ["HELD", "PENDING_DEPOSIT"].includes(item.status) && (item.holdExpiresAt?.getTime() ?? 0) > Date.now();
      if (currentAndUnexpired) {
        await transaction.update(booking).set({
          status: "CONFIRMED",
          depositStatus: "PAID",
          paymentIntentId: intent.id,
          holdExpiresAt: null,
          updatedAt: new Date(),
          version: item.version + 1,
        }).where(eq(booking.id, item.id));
        await enqueueTenantEvent(transaction, organizationId, "booking/confirmed", item.id, item.version + 1);
        return { duplicate: false, confirmed: true, shouldRefund: false, reference: item.reference, version: item.version + 1 };
      }

      if (["HELD", "PENDING_DEPOSIT"].includes(item.status)) {
        await transaction.update(booking).set({ status: "EXPIRED", updatedAt: new Date(), version: item.version + 1 }).where(eq(booking.id, item.id));
      }
      return { duplicate: false, confirmed: false, shouldRefund: true };
    }, "serializable");

    if (outcome.shouldRefund) {
      try {
        const refund = await getStripe().refunds.create({ payment_intent: intent.id }, { idempotencyKey: `booking-deposit-refund-${bookingId}` });
        await withTenant(organizationId, async (transaction) => {
          await transaction.update(booking).set({ depositStatus: "REFUNDED", updatedAt: new Date() }).where(eq(booking.id, bookingId));
          await recordRefund(transaction, { organizationId, bookingId, providerEventId: refund.id, paymentIntentId: intent.id,
            amountMinor: refund.amount, currency: refund.currency });
        });
      } catch (error) {
        logger.error({ bookingId, errorType: error instanceof Error ? error.name : "UnknownError" }, "Automatic refund for an unfulfillable booking failed");
        return NextResponse.json({ error: "Refund needs retry." }, { status: 500 });
      }
    }
    return NextResponse.json({ received: true });
  }

  return NextResponse.json({ received: true });
}
