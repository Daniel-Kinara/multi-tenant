import { Temporal } from "@js-temporal/polyfill";
import { and, eq, gt, inArray, lt, ne, or, sql } from "drizzle-orm";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { availabilityOverride, availabilityRule, booking, calendarBusyInterval, organization, reminderSchedule, service, staff, staffService } from "@/db/schema";
import { generateSlots } from "@/lib/availability/engine";
import { getStripe } from "@/lib/payments";
import { recordRefund } from "@/lib/payment-ledger";
import { getRedis } from "@/lib/redis";
import { rateLimitResponse } from "@/lib/rate-limit";
import { enqueueTenantEvent } from "@/lib/outbox";
import { resolveActiveTenant, withTenant } from "@/lib/tenant-db";
import { tenantSlugSchema } from "@/lib/validation/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), token: z.string().min(32).max(128) }),
  z.object({ action: z.literal("reschedule"), token: z.string().min(32).max(128), staffId: z.string().uuid(), startsAt: z.string().datetime({ offset: true }) }),
]);

type RouteContext = { params: Promise<{ tenantSlug: string; reference: string }> };

async function readBoundedJson(request: NextRequest, maximumBytes: number): Promise<{ value: unknown } | { status: 400 | 413 | 415 }> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") return { status: 415 };
  const contentLength = request.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maximumBytes) return { status: 413 };
  const reader = request.body?.getReader();
  if (!reader) return { status: 400 };
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel().catch(() => undefined);
        return { status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown };
  } catch {
    await reader.cancel().catch(() => undefined);
    return { status: 400 };
  }
}

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

function safeTokenMatches(token: string, expectedHex: string): boolean {
  const actual = hashToken(token);
  const expected = Buffer.from(expectedHex, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

async function resolveBooking(slugValue: string, reference: string) {
  const slug = tenantSlugSchema.safeParse(slugValue);
  if (!slug.success) return null;
  const organizationId = await resolveActiveTenant(slug.data);
  if (!organizationId) return null;
  const item = await withTenant(organizationId, async (transaction) => {
    const [result] = await transaction.select({
      id: booking.id, organizationId: booking.organizationId, reference: booking.reference,
      accessTokenHash: booking.accessTokenHash, customerName: booking.customerName,
      customerEmail: booking.customerEmail, startsAt: booking.startsAt, endsAt: booking.endsAt,
      customerTimezone: booking.customerTimezone, providerTimezone: booking.providerTimezone,
      serviceName: booking.serviceNameSnapshot, priceMinor: booking.priceMinor,
      serviceSlug: service.slug, staffId: booking.staffId,
      depositAmountMinor: booking.depositAmountMinor, currency: booking.currency,
      status: booking.status, depositStatus: booking.depositStatus,
      cancellationNoticeHours: service.cancellationNoticeHours,
      cancellationPolicy: organization.cancellationPolicy,
      staffName: staff.displayName,
    }).from(booking).innerJoin(service, eq(booking.serviceId, service.id))
      .innerJoin(organization, eq(booking.organizationId, organization.id))
      .innerJoin(staff, eq(booking.staffId, staff.id))
      .where(and(eq(booking.organizationId, organizationId), eq(booking.reference, reference))).limit(1);
    return result;
  });
  return item ?? null;
}

export async function GET(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const limited = await rateLimitResponse(request, "booking-portal-read", 20, 60);
  if (limited) return NextResponse.json(await limited.json(), { status: 429, headers: limited.headers });
  const { tenantSlug, reference } = await context.params;
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const item = await resolveBooking(tenantSlug, reference);
  if (!item || !safeTokenMatches(token, item.accessTokenHash)) return NextResponse.json({ error: "Booking link is invalid or expired." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({
    reference: item.reference, customerName: item.customerName, serviceName: item.serviceName,
    serviceSlug: item.serviceSlug, staffId: item.staffId,
    staffName: item.staffName, startsAt: item.startsAt, endsAt: item.endsAt,
    customerTimezone: item.customerTimezone, providerTimezone: item.providerTimezone,
    priceMinor: item.priceMinor, depositAmountMinor: item.depositAmountMinor,
    currency: item.currency, status: item.status, depositStatus: item.depositStatus,
    cancellationNoticeHours: item.cancellationNoticeHours, cancellationPolicy: item.cancellationPolicy,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const limited = await rateLimitResponse(request, "booking-portal-change", 6, 300);
  if (limited) return NextResponse.json(await limited.json(), { status: 429, headers: limited.headers });
  const body = await readBoundedJson(request, 4096);
  if ("status" in body) return NextResponse.json({ error: body.status === 415 ? "Content-Type must be application/json." : body.status === 413 ? "Request is too large." : "Invalid request body." }, { status: body.status });
  const parsed = actionSchema.safeParse(body.value);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { tenantSlug, reference } = await context.params;
  const item = await resolveBooking(tenantSlug, reference);
  if (!item || !safeTokenMatches(parsed.data.token, item.accessTokenHash)) return NextResponse.json({ error: "Booking link is invalid or expired." }, { status: 404 });

  if (parsed.data.action === "cancel") {
    if (["CANCELLED", "EXPIRED"].includes(item.status)) return NextResponse.json({ status: item.status });
    if (["COMPLETED", "NO_SHOW"].includes(item.status)) return NextResponse.json({ error: "This appointment can no longer be cancelled." }, { status: 409 });
    const refundAllowed = Date.now() <= item.startsAt.getTime() - item.cancellationNoticeHours * 3_600_000;
    const cancelled = await withTenant(item.organizationId, async (transaction) => {
      const [current] = await transaction.select({ status: booking.status, depositStatus: booking.depositStatus, paymentIntentId: booking.paymentIntentId, version: booking.version })
        .from(booking).where(eq(booking.id, item.id)).for("update");
      if (!current || ["CANCELLED", "EXPIRED"].includes(current.status)) return null;
      const shouldRefund = refundAllowed && current.depositStatus === "PAID" && Boolean(current.paymentIntentId);
      await transaction.update(booking).set({
        status: "CANCELLED",
        depositStatus: shouldRefund ? "PENDING" : current.depositStatus === "PAID" ? "FORFEITED" : current.depositStatus,
        cancellationReason: "Cancelled by customer",
        cancelledAt: new Date(), updatedAt: new Date(), version: current.version + 1,
      }).where(eq(booking.id, item.id));
      await transaction.update(reminderSchedule).set({ status: "CANCELLED", updatedAt: new Date() })
        .where(and(eq(reminderSchedule.bookingId, item.id), eq(reminderSchedule.status, "SCHEDULED")));
      const version = current.version + 1;
      await enqueueTenantEvent(transaction, item.organizationId, "booking/cancelled", item.id, version);
      return { shouldRefund, paymentIntentId: current.paymentIntentId, version };
    });
    if (!cancelled) return NextResponse.json({ status: "CANCELLED" });
    if (cancelled.shouldRefund && cancelled.paymentIntentId) {
      try {
        const refund = await getStripe().refunds.create({ payment_intent: cancelled.paymentIntentId }, { idempotencyKey: `booking-deposit-refund-${item.id}` });
        await withTenant(item.organizationId, async (transaction) => {
          await transaction.update(booking).set({ depositStatus: "REFUNDED", updatedAt: new Date() }).where(eq(booking.id, item.id));
          await recordRefund(transaction, { organizationId: item.organizationId, bookingId: item.id, providerEventId: refund.id,
            paymentIntentId: cancelled.paymentIntentId!, amountMinor: refund.amount, currency: refund.currency });
        });
      } catch {
        await withTenant(item.organizationId, (transaction) => transaction.update(booking).set({ depositStatus: "PAID", updatedAt: new Date() }).where(eq(booking.id, item.id)));
        return NextResponse.json({ error: "Cancellation saved, but the deposit refund needs staff review." }, { status: 202 });
      }
    }
    return NextResponse.json({ status: "CANCELLED", depositStatus: cancelled.shouldRefund ? "REFUNDED" : item.depositStatus === "PAID" ? "FORFEITED" : item.depositStatus });
  }

  if (parsed.data.action !== "reschedule") return NextResponse.json({ error: "Invalid booking action." }, { status: 400 });
  const rescheduleInput = parsed.data;
  if (item.status !== "CONFIRMED") return NextResponse.json({ error: "Only confirmed bookings can be rescheduled." }, { status: 409 });
  const newStartsAt = new Date(Temporal.Instant.from(rescheduleInput.startsAt).epochMilliseconds);
  if (newStartsAt.getTime() < Date.now() + 60_000) return NextResponse.json({ error: "Choose a future time." }, { status: 400 });
  const lockKey = `booking:reschedule:${item.organizationId}:${rescheduleInput.staffId}:${newStartsAt.toISOString()}`;
  const lockToken = crypto.randomUUID();
  const redis = getRedis();
  const acquired = await redis.set(lockKey, lockToken, { nx: true, px: 30_000 });
  if (acquired !== "OK") return NextResponse.json({ error: "That time is being reserved. Choose another slot." }, { status: 409 });
  try {
    const result = await withTenant(item.organizationId, async (transaction) => {
      await transaction.execute(sql`select id from staff where id = ${rescheduleInput.staffId} and organization_id = ${item.organizationId} for update`);
      const [base] = await transaction.select({ serviceId: booking.serviceId, organizationId: booking.organizationId, depositStatus: booking.depositStatus, version: booking.version })
        .from(booking).where(eq(booking.id, item.id)).for("update");
      if (!base || base.depositStatus !== "PAID") return null;
      const [target] = await transaction.select({ id: staff.id, timezone: staff.timezone }).from(staff).innerJoin(staffService, eq(staff.id, staffService.staffId))
        .where(and(eq(staff.organizationId, item.organizationId), eq(staff.id, rescheduleInput.staffId), eq(staff.active, true), eq(staffService.serviceId, base.serviceId))).limit(1);
      const [chosenService] = await transaction.select().from(service).where(eq(service.id, base.serviceId)).limit(1);
      if (!target || !chosenService) return null;
      const localDate = Temporal.Instant.from(newStartsAt.toISOString()).toZonedDateTimeISO(target.timezone).toPlainDate().toString();
      const newEndsAt = new Date(newStartsAt.getTime() + chosenService.durationMinutes * 60_000);
      const from = new Date(newStartsAt.getTime() - 36 * 3_600_000);
      const through = new Date(newEndsAt.getTime() + 36 * 3_600_000);
      const [rules, overrides, busy, booked] = await Promise.all([
        transaction.select().from(availabilityRule).where(eq(availabilityRule.staffId, target.id)),
        transaction.select().from(availabilityOverride).where(and(eq(availabilityOverride.staffId, target.id), lt(availabilityOverride.startsAt, through), gt(availabilityOverride.endsAt, from))),
        transaction.select({ startsAt: calendarBusyInterval.startsAt, endsAt: calendarBusyInterval.endsAt }).from(calendarBusyInterval).where(and(eq(calendarBusyInterval.staffId, target.id), lt(calendarBusyInterval.startsAt, through), gt(calendarBusyInterval.endsAt, from))),
        transaction.select({ startsAt: booking.occupiedStartsAt, endsAt: booking.occupiedEndsAt }).from(booking).where(and(
          eq(booking.staffId, target.id), ne(booking.id, item.id), inArray(booking.status, ["HELD", "PENDING_DEPOSIT", "CONFIRMED"]),
          lt(booking.occupiedStartsAt, through), gt(booking.occupiedEndsAt, from),
          or(eq(booking.status, "CONFIRMED"), gt(booking.holdExpiresAt, new Date())),
        )),
      ]);
      const slots = generateSlots({ fromDate: localDate, throughDate: localDate, timezone: target.timezone, durationMinutes: chosenService.durationMinutes,
        bufferBeforeMinutes: chosenService.bufferBeforeMinutes, bufferAfterMinutes: chosenService.bufferAfterMinutes,
        rules: rules.map((rule) => ({ weekday: rule.weekday, localStart: rule.localStart, localEnd: rule.localEnd, effectiveFrom: rule.effectiveFrom, effectiveUntil: rule.effectiveUntil })),
        overrides, busy: [...busy, ...booked] });
      if (!slots.some((slot) => new Date(slot.startsAt).getTime() === newStartsAt.getTime())) return null;
      await transaction.update(booking).set({ staffId: target.id, providerTimezone: target.timezone, startsAt: newStartsAt, endsAt: newEndsAt,
        occupiedStartsAt: new Date(newStartsAt.getTime() - chosenService.bufferBeforeMinutes * 60_000),
        occupiedEndsAt: new Date(newEndsAt.getTime() + chosenService.bufferAfterMinutes * 60_000),
        version: base.version + 1, updatedAt: new Date() }).where(eq(booking.id, item.id));
      await transaction.update(reminderSchedule).set({ status: "CANCELLED", updatedAt: new Date() })
        .where(and(eq(reminderSchedule.bookingId, item.id), eq(reminderSchedule.status, "SCHEDULED")));
      await enqueueTenantEvent(transaction, item.organizationId, "booking/rescheduled", item.id, base.version + 1);
      return { version: base.version + 1, startsAt: newStartsAt, endsAt: newEndsAt };
    }, "serializable");
    if (!result) return NextResponse.json({ error: "That time is no longer available." }, { status: 409 });
    return NextResponse.json({ status: "CONFIRMED", startsAt: result.startsAt, endsAt: result.endsAt });
  } catch {
    return NextResponse.json({ error: "That time is no longer available." }, { status: 409 });
  } finally {
    await redis.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", [lockKey], [lockToken]).catch(() => undefined);
  }
}
