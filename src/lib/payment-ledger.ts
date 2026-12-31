import { paymentEvent } from "@/db/schema";
import type { TenantTransaction } from "@/lib/tenant-db";

export async function recordRefund(
  transaction: TenantTransaction,
  input: { organizationId: string; bookingId: string; providerEventId: string; paymentIntentId: string; amountMinor: number; currency: string },
): Promise<void> {
  await transaction.insert(paymentEvent).values({
    organizationId: input.organizationId,
    bookingId: input.bookingId,
    provider: "STRIPE",
    providerEventId: input.providerEventId,
    paymentIntentId: input.paymentIntentId,
    eventType: "refund.created",
    amountMinor: input.amountMinor,
    currency: input.currency.toUpperCase(),
  }).onConflictDoNothing();
}
