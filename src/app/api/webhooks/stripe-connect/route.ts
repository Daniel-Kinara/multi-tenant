import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { NextRequest, NextResponse } from "next/server";

import { organization, tenantRoute } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { getStripe } from "@/lib/payments";
import { resolveTenantByStripeAccount, withTenant } from "@/lib/tenant-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const secret = getEnv().STRIPE_CONNECT_WEBHOOK_SECRET;
  const signature = request.headers.get("stripe-signature");
  if (!secret) return NextResponse.json({ error: "Connect webhook is not configured." }, { status: 503 });
  if (!signature) return NextResponse.json({ error: "Missing signature." }, { status: 400 });
  let event: Stripe.Event;
  try { event = getStripe().webhooks.constructEvent(await request.text(), signature, secret); }
  catch { return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 }); }

  if (event.type === "account.updated") {
    const account = event.data.object as Stripe.Account;
    const organizationId = await resolveTenantByStripeAccount(account.id);
    if (organizationId) await withTenant(organizationId, async (transaction) => {
      await transaction.update(organization).set({ stripeChargesEnabled: account.charges_enabled, stripePayoutsEnabled: account.payouts_enabled, updatedAt: new Date() })
        .where(eq(organization.id, organizationId));
    });
  } else if (event.type === "account.application.deauthorized" && event.account) {
    const organizationId = await resolveTenantByStripeAccount(event.account);
    if (organizationId) await withTenant(organizationId, async (transaction) => {
      await transaction.update(organization).set({ stripeAccountId: null, stripeChargesEnabled: false, stripePayoutsEnabled: false, updatedAt: new Date() }).where(eq(organization.id, organizationId));
      await transaction.update(tenantRoute).set({ stripeAccountId: null, updatedAt: new Date() }).where(eq(tenantRoute.organizationId, organizationId));
    });
  }
  return NextResponse.json({ received: true });
}
