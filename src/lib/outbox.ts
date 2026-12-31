import { outboxEvent } from "@/db/schema";
import type { TenantTransaction } from "@/lib/tenant-db";

export type ApplicationEventName = "booking/confirmed" | "booking/rescheduled" | "booking/cancelled";

export async function enqueueTenantEvent(
  transaction: TenantTransaction,
  organizationId: string,
  eventName: ApplicationEventName,
  bookingId: string,
  version: number,
): Promise<void> {
  await transaction.insert(outboxEvent).values({
    organizationId,
    eventName,
    idempotencyKey: `${eventName}:${bookingId}:${version}`,
    payload: { organizationId, bookingId, version },
  }).onConflictDoNothing();
}
