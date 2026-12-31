import { and, eq, inArray, lte } from "drizzle-orm";

import { booking } from "@/db/schema";
import { getStripe } from "@/lib/payments";
import { withTenant } from "@/lib/tenant-db";

export async function expireTenantHolds(organizationId: string): Promise<number> {
  const expired = await withTenant(organizationId, async (transaction) => transaction.update(booking)
    .set({ status: "EXPIRED", updatedAt: new Date() })
    .where(and(eq(booking.organizationId, organizationId), inArray(booking.status, ["HELD", "PENDING_DEPOSIT"]), lte(booking.holdExpiresAt, new Date())))
    .returning({ id: booking.id, paymentIntentId: booking.paymentIntentId }));
  for (const item of expired) {
    if (!item.paymentIntentId) continue;
    try {
      await getStripe().paymentIntents.cancel(item.paymentIntentId, {}, { idempotencyKey: `booking-expire-${item.id}` });
    } catch {
      // A succeeded intent is handled by the verified webhook, which refunds the now-unavailable slot.
      // Other terminal states need no additional work here.
    }
  }
  return expired.length;
}
