import { Temporal } from "@js-temporal/polyfill";
import { and, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import {
  availabilityOverride,
  availabilityRule,
  booking,
  calendarBusyInterval,
  organization,
  service,
  staff,
  staffService,
} from "@/db/schema";
import { generateSlots } from "@/lib/availability/engine";
import { getEnv } from "@/lib/env";
import { getRedis } from "@/lib/redis";
import { getStripe } from "@/lib/payments";
import { enqueueTenantEvent } from "@/lib/outbox";
import { rateLimitResponse } from "@/lib/rate-limit";
import { resolveActiveTenant, withTenant } from "@/lib/tenant-db";
import { tenantSlugSchema } from "@/lib/validation/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  serviceSlug: z.string().trim().min(1).max(80).regex(/^[a-z0-9-]+$/),
  staffId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  customerTimezone: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().max(254),
  phoneE164: z.string().trim().regex(/^\+[1-9][0-9]{7,14}$/).optional().or(z.literal("")),
  intakeAnswers: z.record(z.string(), z.string().max(1000)).default({}).superRefine((value, context) => {
    if (Object.keys(value).length > 20) context.addIssue({ code: "custom", message: "Too many intake answers." });
  }),
  idempotencyKey: z.string().uuid(),
});

type RouteContext = { params: Promise<{ tenantSlug: string }> };
type CreatedBooking = {
  id: string;
  reference: string;
  accessToken: string;
  startsAt: Date;
  endsAt: Date;
  depositAmountMinor: number;
  currency: string;
  status: "HELD" | "CONFIRMED" | "PENDING_DEPOSIT";
  organizationId: string;
  organizationName: string;
  serviceName: string;
  customerEmail: string;
  stripeAccountId: string | null;
  holdExpiresAt: Date;
  paymentIntentId: string | null;
};

function validTimezone(timezone: string): boolean {
  try { Temporal.Now.zonedDateTimeISO(timezone); return true; } catch { return false; }
}

function accessTokenFor(organizationId: string, idempotencyKey: string): string {
  return createHmac("sha256", getEnv().BETTER_AUTH_SECRET)
    .update(`booking-access:${organizationId}:${idempotencyKey}`)
    .digest("base64url");
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function readBoundedBody(request: NextRequest, maximumBytes: number): Promise<{ text: string } | { tooLarge: true } | { invalid: true }> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maximumBytes) return { tooLarge: true };
  const reader = request.body?.getReader();
  if (!reader) return { text: "" };
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel();
        return { tooLarge: true };
      }
      chunks.push(value);
    }
    const body = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(body) };
  } catch {
    await reader.cancel().catch(() => undefined);
    return { invalid: true };
  }
}

export async function POST(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const limited = await rateLimitResponse(request, "booking-create", 8, 300);
  if (limited) return NextResponse.json(await limited.json(), { status: 429, headers: limited.headers });

  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Content-Type must be application/json." }, { status: 415 });
  }
  const bodyResult = await readBoundedBody(request, 16_384);
  if ("tooLarge" in bodyResult) return NextResponse.json({ error: "Request is too large." }, { status: 413 });
  if ("invalid" in bodyResult) return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  let requestBody: unknown;
  try { requestBody = JSON.parse(bodyResult.text || "null"); }
  catch { return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 }); }
  const parsed = requestSchema.safeParse(requestBody);
  if (!parsed.success) return NextResponse.json({ error: "Please check the booking details and try again." }, { status: 400 });
  if (request.headers.get("idempotency-key") !== parsed.data.idempotencyKey) return NextResponse.json({ error: "The idempotency key is required and must match the request body." }, { status: 400 });
  if (!validTimezone(parsed.data.customerTimezone)) return NextResponse.json({ error: "Invalid IANA timezone." }, { status: 400 });

  const slug = tenantSlugSchema.safeParse((await context.params).tenantSlug);
  if (!slug.success) return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
  const organizationId = await resolveActiveTenant(slug.data);
  if (!organizationId) return NextResponse.json({ error: "Workspace not found." }, { status: 404 });

  const accessToken = accessTokenFor(organizationId, parsed.data.idempotencyKey);
  const startsAt = new Date(Temporal.Instant.from(parsed.data.startsAt).epochMilliseconds);
  if (startsAt.getTime() < Date.now() + 60_000 || startsAt.getTime() > Date.now() + 90 * 24 * 60 * 60_000) {
    return NextResponse.json({ error: "Choose a future appointment within the next 90 days." }, { status: 400 });
  }
  const lockName = `booking:hold:${organizationId}:${parsed.data.staffId}:${startsAt.toISOString()}`;
  const lockToken = randomUUID();
  const redis = getRedis();
  const acquired = await redis.set(lockName, lockToken, { nx: true, px: 30_000 });
  if (acquired !== "OK") return NextResponse.json({ error: "That time is being reserved. Refresh availability and choose another slot." }, { status: 409 });

  try {
    const created = await withTenant(organizationId, async (transaction): Promise<CreatedBooking | null> => {
      const [existing] = await transaction.select().from(booking)
        .where(and(eq(booking.organizationId, organizationId), eq(booking.idempotencyKey, parsed.data.idempotencyKey)))
        .limit(1);
      if (existing) {
        const [tenant] = await transaction.select({ name: organization.name, stripeAccountId: organization.stripeAccountId })
          .from(organization).where(eq(organization.id, organizationId)).limit(1);
        if (!tenant) return null;
        const [chosenService] = await transaction.select({ name: service.name }).from(service).where(eq(service.id, existing.serviceId)).limit(1);
        if (!chosenService || existing.customerEmail.toLowerCase() !== parsed.data.email.toLowerCase()) {
          throw new Error("IDEMPOTENCY_CONFLICT");
        }
        return {
          id: existing.id, reference: existing.reference, accessToken,
          startsAt: existing.startsAt, endsAt: existing.endsAt,
          depositAmountMinor: existing.depositAmountMinor, currency: existing.currency,
          status: existing.status as CreatedBooking["status"], organizationId,
          organizationName: tenant.name, serviceName: chosenService.name,
          customerEmail: existing.customerEmail, stripeAccountId: tenant.stripeAccountId,
          holdExpiresAt: existing.holdExpiresAt ?? existing.createdAt,
          paymentIntentId: existing.paymentIntentId,
        };
      }

      // The Redis key serializes competing app requests; this row lock and exclusion constraint
      // remain authoritative if the cache is unavailable or a second application instance races.
      await transaction.execute(sql`select id from staff where id = ${parsed.data.staffId} and organization_id = ${organizationId} for update`);
      await transaction.update(booking).set({ status: "EXPIRED", updatedAt: new Date() }).where(and(
        eq(booking.organizationId, organizationId), eq(booking.staffId, parsed.data.staffId),
        inArray(booking.status, ["HELD", "PENDING_DEPOSIT"]), lt(booking.holdExpiresAt, new Date()),
      ));
      const [tenant] = await transaction.select({ name: organization.name, timezone: organization.defaultTimezone, stripeAccountId: organization.stripeAccountId, chargesEnabled: organization.stripeChargesEnabled })
        .from(organization).where(eq(organization.id, organizationId)).limit(1);
      const [selectedService] = await transaction.select().from(service).where(and(
        eq(service.organizationId, organizationId), eq(service.slug, parsed.data.serviceSlug), eq(service.active, true),
      )).limit(1);
      const [person] = await transaction.select().from(staff).innerJoin(staffService, eq(staff.id, staffService.staffId))
        .where(and(eq(staff.organizationId, organizationId), eq(staff.id, parsed.data.staffId), eq(staff.active, true), eq(staffService.serviceId, selectedService?.id ?? "00000000-0000-0000-0000-000000000000"))).limit(1);
      if (!tenant || !selectedService || !person) return null;

      const servicePerson = person.staff;
      const localDate = Temporal.Instant.from(startsAt.toISOString()).toZonedDateTimeISO(servicePerson.timezone).toPlainDate().toString();
      const endAt = new Date(startsAt.getTime() + selectedService.durationMinutes * 60_000);
      const windowStart = new Date(startsAt.getTime() - 36 * 60 * 60_000);
      const windowEnd = new Date(endAt.getTime() + 36 * 60 * 60_000);
      const [rules, overrides, busy, booked] = await Promise.all([
        transaction.select().from(availabilityRule).where(eq(availabilityRule.staffId, servicePerson.id)),
        transaction.select().from(availabilityOverride).where(and(eq(availabilityOverride.staffId, servicePerson.id), lt(availabilityOverride.startsAt, windowEnd), gt(availabilityOverride.endsAt, windowStart))),
        transaction.select({ startsAt: calendarBusyInterval.startsAt, endsAt: calendarBusyInterval.endsAt }).from(calendarBusyInterval)
          .where(and(eq(calendarBusyInterval.staffId, servicePerson.id), lt(calendarBusyInterval.startsAt, windowEnd), gt(calendarBusyInterval.endsAt, windowStart))),
        transaction.select({ startsAt: booking.occupiedStartsAt, endsAt: booking.occupiedEndsAt })
          .from(booking).innerJoin(service, eq(booking.serviceId, service.id)).where(and(
            eq(booking.staffId, servicePerson.id), inArray(booking.status, ["HELD", "PENDING_DEPOSIT", "CONFIRMED"]),
            lt(booking.occupiedStartsAt, windowEnd), gt(booking.occupiedEndsAt, windowStart),
            or(eq(booking.status, "CONFIRMED"), gt(booking.holdExpiresAt, new Date())),
          )),
      ]);
      const slots = generateSlots({
        fromDate: localDate, throughDate: localDate, timezone: servicePerson.timezone,
        durationMinutes: selectedService.durationMinutes,
        bufferBeforeMinutes: selectedService.bufferBeforeMinutes,
        bufferAfterMinutes: selectedService.bufferAfterMinutes,
        rules: rules.map((rule) => ({ weekday: rule.weekday, localStart: rule.localStart, localEnd: rule.localEnd, effectiveFrom: rule.effectiveFrom, effectiveUntil: rule.effectiveUntil })),
        overrides,
        busy: [...busy, ...booked],
      });
      if (!slots.some((slot) => new Date(slot.startsAt).getTime() === startsAt.getTime())) {
        throw new Error("SLOT_UNAVAILABLE");
      }

      const depositAmountMinor = selectedService.depositType === "FIXED"
        ? selectedService.depositValue
        : Math.round(selectedService.priceMinor * selectedService.depositValue / 10_000);
      if (depositAmountMinor > 0) {
        const paymentEnv = getEnv();
        if (!tenant.stripeAccountId || !tenant.chargesEnabled) throw new Error("PAYOUT_NOT_READY");
        if (!paymentEnv.STRIPE_SECRET_KEY || !paymentEnv.STRIPE_WEBHOOK_SECRET || !paymentEnv.STRIPE_PUBLISHABLE_KEY || paymentEnv.STRIPE_PLATFORM_FEE_BPS === undefined) {
          throw new Error("PAYMENTS_NOT_CONFIGURED");
        }
      }
      const holdExpiresAt = new Date(Date.now() + 10 * 60_000);
      const id = randomUUID();
      const reference = randomBytes(8).toString("hex").toUpperCase();
      const status = depositAmountMinor === 0 ? "CONFIRMED" : "HELD";
      const [inserted] = await transaction.insert(booking).values({
        id, organizationId, serviceId: selectedService.id, staffId: servicePerson.id,
        reference, accessTokenHash: tokenHash(accessToken), customerName: parsed.data.name,
        customerEmail: parsed.data.email.toLowerCase(), customerPhoneE164: parsed.data.phoneE164 || null,
        intakeAnswers: parsed.data.intakeAnswers, customerTimezone: parsed.data.customerTimezone,
        providerTimezone: servicePerson.timezone, startsAt, endsAt: endAt,
        occupiedStartsAt: new Date(startsAt.getTime() - selectedService.bufferBeforeMinutes * 60_000),
        occupiedEndsAt: new Date(endAt.getTime() + selectedService.bufferAfterMinutes * 60_000),
        serviceNameSnapshot: selectedService.name, priceMinor: selectedService.priceMinor,
        depositAmountMinor, currency: selectedService.currency, status,
        depositStatus: depositAmountMinor === 0 ? "PAID" : "PENDING",
        holdExpiresAt, idempotencyKey: parsed.data.idempotencyKey,
      }).returning();
      if (status === "CONFIRMED") await enqueueTenantEvent(transaction, organizationId, "booking/confirmed", inserted.id, inserted.version);

      return {
        id: inserted.id, reference, accessToken, startsAt, endsAt: endAt, depositAmountMinor,
        currency: selectedService.currency, status, organizationId, organizationName: tenant.name,
        serviceName: selectedService.name, customerEmail: inserted.customerEmail,
        stripeAccountId: tenant.stripeAccountId,
        holdExpiresAt, paymentIntentId: null,
      };
    }, "serializable");

    if (!created) return NextResponse.json({ error: "Service or staff member is no longer available." }, { status: 404 });
    if (created.paymentIntentId && created.status === "PENDING_DEPOSIT") {
      const intent = await getStripe().paymentIntents.retrieve(created.paymentIntentId);
      return NextResponse.json({ bookingReference: created.reference, accessToken, clientSecret: intent.client_secret, status: created.status });
    }

    let clientSecret: string | null = null;
    if (created.depositAmountMinor > 0 && created.status === "HELD") {
      if (!created.stripeAccountId) {
        await withTenant(organizationId, async (transaction) => {
          await transaction.update(booking).set({ status: "CANCELLED", cancellationReason: "Payout account unavailable", cancelledAt: new Date(), updatedAt: new Date() }).where(eq(booking.id, created.id));
        });
        return NextResponse.json({ error: "This workspace is not ready to accept deposits yet." }, { status: 503 });
      }
      const env = getEnv();
      const appFee = Math.floor(created.depositAmountMinor * (env.STRIPE_PLATFORM_FEE_BPS ?? 0) / 10_000);
      const intent = await getStripe().paymentIntents.create({
        amount: created.depositAmountMinor,
        currency: created.currency.toLowerCase(),
        receipt_email: created.customerEmail,
        description: `${created.serviceName} deposit · ${created.organizationName}`,
        automatic_payment_methods: { enabled: true },
        application_fee_amount: appFee,
        transfer_data: { destination: created.stripeAccountId },
        metadata: { organizationId, bookingId: created.id },
      }, { idempotencyKey: `booking-${created.id}-payment-v1` });
      if (!intent.client_secret) throw new Error("Stripe did not return a payment client secret.");
      await withTenant(organizationId, async (transaction) => {
        await transaction.update(booking).set({ status: "PENDING_DEPOSIT", paymentIntentId: intent.id, updatedAt: new Date() })
          .where(and(eq(booking.id, created.id), eq(booking.status, "HELD")));
      });
      clientSecret = intent.client_secret;
    }

    return NextResponse.json({ bookingReference: created.reference, accessToken, clientSecret, status: clientSecret ? "PENDING_DEPOSIT" : created.status }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "PAYOUT_NOT_READY") return NextResponse.json({ error: "This workspace must finish its Stripe payout setup before accepting deposits." }, { status: 503 });
    if (error instanceof Error && error.message === "PAYMENTS_NOT_CONFIGURED") return NextResponse.json({ error: "Deposit payments are not configured for this platform yet." }, { status: 503 });
    if (error instanceof Error && error.message === "SLOT_UNAVAILABLE") return NextResponse.json({ error: "That time is no longer available. Refresh and choose another slot." }, { status: 409 });
    if (error instanceof Error && error.message === "IDEMPOTENCY_CONFLICT") return NextResponse.json({ error: "This request key was already used for another booking." }, { status: 409 });
    if (error instanceof Error && (error.message.includes("exclusion") || error.message.includes("booking_no_overlap_excl") || error.message === "40001")) {
      return NextResponse.json({ error: "That time was just booked. Refresh and choose another slot." }, { status: 409 });
    }
    return NextResponse.json({ error: "We could not reserve this time. Please try again." }, { status: 503 });
  } finally {
    await redis.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", [lockName], [lockToken]).catch(() => undefined);
  }
}
