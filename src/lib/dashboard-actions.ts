"use server";

import { and, eq, gt, inArray, lt, lte, or, sql } from "drizzle-orm";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Resend } from "resend";
import { z } from "zod";
import { Temporal } from "@js-temporal/polyfill";

import { availabilityOverride, availabilityRule, booking, calendarBusyInterval, invitation, organization, organizationMember, service, staff, staffService, tenantRoute, userWorkspaceIndex } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { getStripe } from "@/lib/payments";
import { recordRefund } from "@/lib/payment-ledger";
import { enqueueTenantEvent } from "@/lib/outbox";
import { getRedis } from "@/lib/redis";
import { currentSession, requireTenantMember } from "@/lib/tenancy";
import { resolveActiveTenant, withTenant } from "@/lib/tenant-db";
import { generateSlots, instantAfterDateEnd, instantForDateStart } from "@/lib/availability/engine";

function text(form: FormData, key: string): string { return String(form.get(key) ?? "").trim(); }
function fail(message: string): never { redirect(`?error=${encodeURIComponent(message)}`); }

export async function createServiceAction(form: FormData): Promise<void> {
  const slugValue = text(form, "name").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  const parsed = z.object({
    tenantSlug: z.string().min(1), name: z.string().min(2).max(160), slug: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    description: z.string().max(2000), duration: z.coerce.number().int().min(5).max(1440),
    before: z.coerce.number().int().min(0).max(1440), after: z.coerce.number().int().min(0).max(1440),
    price: z.coerce.number().min(0).max(1000000), depositType: z.enum(["FIXED", "PERCENTAGE"]),
    depositValue: z.coerce.number().min(0), cancellation: z.coerce.number().int().min(0).max(8760),
  }).safeParse({ tenantSlug: text(form, "tenantSlug"), name: text(form, "name"), slug: text(form, "slug") || slugValue,
    description: text(form, "description"), duration: text(form, "duration"), before: text(form, "before"), after: text(form, "after"),
    price: text(form, "price"), depositType: text(form, "depositType"), depositValue: text(form, "depositValue"), cancellation: text(form, "cancellation") });
  if (!parsed.success) fail("Check the service details and try again.");
  const { tenantSlug, name, slug, description, duration, before, after, price, depositType, depositValue, cancellation } = parsed.data;
  let access;
  try { access = await requireTenantMember(tenantSlug, ["OWNER", "ADMIN"]); } catch { fail("You do not have permission to manage services."); }
  const priceMinor = Math.round(price * 100);
  const depositAmount = depositType === "FIXED" ? Math.round(depositValue * 100) : Math.round(depositValue * 100);
  const depositLimit = depositType === "FIXED" ? priceMinor : 10_000;
  if (depositAmount > depositLimit) fail("Deposit cannot exceed the service price or 100%.");
  try {
    await withTenant(access.organizationId, async (transaction) => {
      const [firstStaff] = await transaction.select({ id: staff.id }).from(staff)
        .where(and(eq(staff.organizationId, access.organizationId), eq(staff.active, true))).limit(1);
      if (!firstStaff) throw new Error("Add an active staff member before creating a service.");
      const [workspace] = await transaction.select({ currency: organization.currency }).from(organization).where(eq(organization.id, access.organizationId)).limit(1);
      const [created] = await transaction.insert(service).values({ organizationId: access.organizationId, name, slug, description,
        durationMinutes: duration, bufferBeforeMinutes: before, bufferAfterMinutes: after,
        priceMinor, currency: workspace!.currency, depositType, depositValue: depositAmount,
        cancellationNoticeHours: cancellation, active: true }).returning({ id: service.id });
      await transaction.insert(staffService).values({ organizationId: access.organizationId, staffId: firstStaff.id, serviceId: created.id });
    });
  } catch { fail("Could not save the service. Check for a duplicate service URL."); }
  revalidatePath(`/dashboard/${tenantSlug}/services`);
  redirect(`/dashboard/${tenantSlug}/services?saved=1`);
}

export async function toggleServiceAction(form: FormData): Promise<void> {
  const tenantSlug = text(form, "tenantSlug");
  const serviceId = text(form, "serviceId");
  let access;
  try { access = await requireTenantMember(tenantSlug, ["OWNER", "ADMIN"]); } catch { fail("You do not have permission to manage services."); }
  await withTenant(access.organizationId, async (transaction) => {
    const [current] = await transaction.select({ active: service.active }).from(service)
      .where(and(eq(service.id, serviceId), eq(service.organizationId, access.organizationId))).limit(1);
    if (current) await transaction.update(service).set({ active: !current.active, updatedAt: new Date() })
      .where(and(eq(service.id, serviceId), eq(service.organizationId, access.organizationId)));
  });
  revalidatePath(`/dashboard/${tenantSlug}/services`);
  redirect(`/dashboard/${tenantSlug}/services?saved=1`);
}

export async function updateServiceStaffAssignmentsAction(form: FormData): Promise<void> {
  const tenantSlug = text(form, "tenantSlug");
  const serviceId = text(form, "serviceId");
  const selectedIds = [...new Set(form.getAll("staffId").map(String))];
  if (selectedIds.length === 0 || selectedIds.length > 100) fail("Select at least one staff member.");
  let access;
  try { access = await requireTenantMember(tenantSlug, ["OWNER", "ADMIN"]); } catch { fail("You do not have permission to manage service assignments."); }
  try {
    await withTenant(access.organizationId, async (transaction) => {
      const [selectedService] = await transaction.select({ id: service.id }).from(service)
        .where(and(eq(service.id, serviceId), eq(service.organizationId, access.organizationId))).limit(1);
      const validStaff = await transaction.select({ id: staff.id }).from(staff)
        .where(and(eq(staff.organizationId, access.organizationId), eq(staff.active, true)));
      const validSet = new Set(validStaff.map((person) => person.id));
      if (!selectedService || selectedIds.some((id) => !validSet.has(id))) throw new Error("Invalid service or staff selection.");
      await transaction.delete(staffService).where(and(eq(staffService.organizationId, access.organizationId), eq(staffService.serviceId, serviceId)));
      await transaction.insert(staffService).values(selectedIds.map((staffId) => ({ organizationId: access.organizationId, staffId, serviceId })));
    });
  } catch { fail("Could not update service assignments."); }
  revalidatePath(`/dashboard/${tenantSlug}/services`);
  redirect(`/dashboard/${tenantSlug}/services?saved=1`);
}

export async function setWeeklyAvailabilityAction(form: FormData): Promise<void> {
  const tenantSlug = text(form, "tenantSlug");
  const staffId = text(form, "staffId");
  const weekdays = form.getAll("weekday").map(String).map(Number);
  const start = text(form, "localStart");
  const end = text(form, "localEnd");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || start >= end || weekdays.length < 1 || weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) fail("Choose valid weekdays and working hours.");
  let access;
  try { access = await requireTenantMember(tenantSlug); } catch { fail("Sign in to change availability."); }
  await withTenant(access.organizationId, async (transaction) => {
    const [person] = await transaction.select({ id: staff.id, userId: staff.userId }).from(staff)
      .where(and(eq(staff.id, staffId), eq(staff.organizationId, access.organizationId))).limit(1);
    if (!person || (access.member.role === "STAFF" && person.userId !== access.session.user.id) || access.member.role === "RECEPTIONIST") throw new Error("No permission");
    await transaction.insert(availabilityRule).values([...new Set(weekdays)].map((weekday) => ({ organizationId: access.organizationId, staffId, weekday, localStart: start, localEnd: end })));
  }).catch(() => fail("Could not save these working hours."));
  revalidatePath(`/dashboard/${tenantSlug}/availability`);
  redirect(`/dashboard/${tenantSlug}/availability?saved=1`);
}

export async function addDayOffAction(form: FormData): Promise<void> {
  const tenantSlug = text(form, "tenantSlug");
  const staffId = text(form, "staffId");
  const date = text(form, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail("Choose a valid date.");
  let access;
  try { access = await requireTenantMember(tenantSlug); } catch { fail("Sign in to change availability."); }
  await withTenant(access.organizationId, async (transaction) => {
    const [person] = await transaction.select({ timezone: staff.timezone, userId: staff.userId }).from(staff)
      .where(and(eq(staff.id, staffId), eq(staff.organizationId, access.organizationId))).limit(1);
    if (!person || (access.member.role === "STAFF" && person.userId !== access.session.user.id) || access.member.role === "RECEPTIONIST") throw new Error("No permission");
    await transaction.insert(availabilityOverride).values({ organizationId: access.organizationId, staffId,
      startsAt: instantForDateStart(date, person.timezone), endsAt: instantAfterDateEnd(date, person.timezone), available: false,
      reason: "Provider time off" });
  }).catch(() => fail("Could not add this date off."));
  revalidatePath(`/dashboard/${tenantSlug}/availability`);
  redirect(`/dashboard/${tenantSlug}/availability?saved=1`);
}

export async function deleteAvailabilityRuleAction(form: FormData): Promise<void> {
  const tenantSlug = text(form, "tenantSlug");
  const id = text(form, "ruleId");
  let access;
  try { access = await requireTenantMember(tenantSlug); } catch { fail("Sign in to change availability."); }
  await withTenant(access.organizationId, async (transaction) => {
    const [rule] = await transaction.select({ userId: staff.userId }).from(availabilityRule).innerJoin(staff, eq(availabilityRule.staffId, staff.id))
      .where(and(eq(availabilityRule.id, id), eq(availabilityRule.organizationId, access.organizationId))).limit(1);
    if (!rule || (access.member.role === "STAFF" && rule.userId !== access.session.user.id) || access.member.role === "RECEPTIONIST") throw new Error("No permission");
    await transaction.delete(availabilityRule).where(and(eq(availabilityRule.id, id), eq(availabilityRule.organizationId, access.organizationId)));
  }).catch(() => fail("Could not remove that schedule."));
  revalidatePath(`/dashboard/${tenantSlug}/availability`);
  redirect(`/dashboard/${tenantSlug}/availability?saved=1`);
}

export async function updateBookingAction(form: FormData): Promise<void> {
  const tenantSlug = text(form, "tenantSlug");
  const bookingId = text(form, "bookingId");
  const action = z.enum(["complete", "no-show", "refund"]).safeParse(text(form, "action"));
  if (!action.success) fail("Invalid booking action.");
  let access;
  try { access = await requireTenantMember(tenantSlug, ["OWNER", "ADMIN", "STAFF", "RECEPTIONIST"]); } catch { fail("You do not have permission to manage bookings."); }
  const item = await withTenant(access.organizationId, async (transaction) => {
    const [result] = await transaction.select({ id: booking.id, status: booking.status, depositStatus: booking.depositStatus,
      paymentIntentId: booking.paymentIntentId, staffUserId: staff.userId }).from(booking).innerJoin(staff, eq(booking.staffId, staff.id))
      .where(and(eq(booking.id, bookingId), eq(booking.organizationId, access.organizationId))).limit(1);
    return result;
  });
  if (!item || (access.member.role === "STAFF" && item.staffUserId !== access.session.user.id)) fail("Booking not found.");
  if (action.data === "refund") {
    if (item.depositStatus !== "PAID" || !item.paymentIntentId) fail("This booking has no paid deposit to refund.");
    try {
      const refund = await getStripe().refunds.create({ payment_intent: item.paymentIntentId }, { idempotencyKey: `booking-deposit-refund-${item.id}` });
      await withTenant(access.organizationId, async (transaction) => {
        await transaction.update(booking).set({ depositStatus: "REFUNDED", updatedAt: new Date() }).where(eq(booking.id, item.id));
        await recordRefund(transaction, { organizationId: access.organizationId, bookingId: item.id, providerEventId: refund.id,
          paymentIntentId: item.paymentIntentId!, amountMinor: refund.amount, currency: refund.currency });
      });
    } catch { fail("The payment provider could not issue the refund. Retry or review the Stripe dashboard."); }
  } else {
    await withTenant(access.organizationId, async (transaction) => {
      await transaction.update(booking).set({ status: action.data === "complete" ? "COMPLETED" : "NO_SHOW",
        depositStatus: action.data === "no-show" && item.depositStatus === "PAID" ? "FORFEITED" : item.depositStatus,
        updatedAt: new Date() }).where(and(eq(booking.id, item.id), eq(booking.organizationId, access.organizationId)));
    });
  }
  revalidatePath(`/dashboard/${tenantSlug}/bookings`);
  redirect(`/dashboard/${tenantSlug}/bookings?saved=1`);
}

export async function createWalkInBookingAction(form: FormData): Promise<void> {
  const tenantSlug = text(form, "tenantSlug");
  const parsed = z.object({
    serviceId: z.string().uuid(), staffId: z.string().uuid(), date: z.string().date(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), name: z.string().trim().min(1).max(160),
    email: z.string().trim().email().max(254), phone: z.string().trim().optional(),
  }).safeParse({ serviceId: text(form, "serviceId"), staffId: text(form, "staffId"), date: text(form, "date"),
    time: text(form, "time"), name: text(form, "name"), email: text(form, "email"), phone: text(form, "phone") });
  if (!parsed.success || (parsed.data.phone && !/^\+[1-9][0-9]{7,14}$/.test(parsed.data.phone))) fail("Check the walk-in booking details.");
  let access;
  try { access = await requireTenantMember(tenantSlug, ["OWNER", "ADMIN", "STAFF", "RECEPTIONIST"]); }
  catch { fail("You do not have permission to create bookings."); }
  const { serviceId, staffId, date, time, name, email, phone } = parsed.data;
  const lockKey = `walk-in:${access.organizationId}:${staffId}:${date}:${time}`;
  const lockToken = randomUUID();
  const redis = getRedis();
  if (await redis.set(lockKey, lockToken, { nx: true, px: 30_000 }) !== "OK") fail("This time is being booked. Refresh and try another slot.");
  try {
    await withTenant(access.organizationId, async (transaction) => {
      await transaction.execute(sql`select id from staff where id = ${staffId} and organization_id = ${access.organizationId} for update`);
      const [person] = await transaction.select().from(staff)
        .where(and(eq(staff.organizationId, access.organizationId), eq(staff.id, staffId), eq(staff.active, true))).limit(1);
      const [assigned] = await transaction.select().from(service).innerJoin(staffService, eq(service.id, staffService.serviceId))
        .where(and(eq(service.organizationId, access.organizationId), eq(service.id, serviceId), eq(service.active, true), eq(staffService.staffId, staffId))).limit(1);
      if (!person || !assigned) throw new Error("Service or staff member not found.");
      if (access.member.role === "STAFF" && person.userId !== access.session.user.id) throw new Error("Staff members can only create their own bookings.");
      const selectedService = assigned.service;
      const startZoned = Temporal.PlainDateTime.from(`${date}T${time}:00`).toZonedDateTime(person.timezone, { disambiguation: "reject" });
      const startsAt = new Date(startZoned.epochMilliseconds);
      const endsAt = new Date(startsAt.getTime() + selectedService.durationMinutes * 60_000);
      if (startsAt.getTime() <= Date.now() || startsAt.getTime() > Date.now() + 90 * 24 * 60 * 60_000) throw new Error("Choose a future time within the next 90 days.");
      const from = new Date(startsAt.getTime() - 36 * 60 * 60_000);
      const through = new Date(endsAt.getTime() + 36 * 60 * 60_000);
      const [rules, overrides, busy, booked] = await Promise.all([
        transaction.select().from(availabilityRule).where(eq(availabilityRule.staffId, person.id)),
        transaction.select().from(availabilityOverride).where(and(eq(availabilityOverride.staffId, person.id), lt(availabilityOverride.startsAt, through), gt(availabilityOverride.endsAt, from))),
        transaction.select({ startsAt: calendarBusyInterval.startsAt, endsAt: calendarBusyInterval.endsAt }).from(calendarBusyInterval)
          .where(and(eq(calendarBusyInterval.staffId, person.id), lt(calendarBusyInterval.startsAt, through), gt(calendarBusyInterval.endsAt, from))),
        transaction.select({ startsAt: booking.occupiedStartsAt, endsAt: booking.occupiedEndsAt }).from(booking).where(and(
          eq(booking.staffId, person.id), inArray(booking.status, ["HELD", "PENDING_DEPOSIT", "CONFIRMED"]),
          lt(booking.occupiedStartsAt, through), gt(booking.occupiedEndsAt, from),
          or(eq(booking.status, "CONFIRMED"), gt(booking.holdExpiresAt, new Date())),
        )),
      ]);
      const validSlots = generateSlots({ fromDate: date, throughDate: date, timezone: person.timezone,
        durationMinutes: selectedService.durationMinutes, bufferBeforeMinutes: selectedService.bufferBeforeMinutes, bufferAfterMinutes: selectedService.bufferAfterMinutes,
        rules: rules.map((rule) => ({ weekday: rule.weekday, localStart: rule.localStart, localEnd: rule.localEnd, effectiveFrom: rule.effectiveFrom, effectiveUntil: rule.effectiveUntil })),
        overrides, busy: [...busy, ...booked] });
      if (!validSlots.some((slot) => new Date(slot.startsAt).getTime() === startsAt.getTime())) throw new Error("That time is outside the schedule or unavailable.");
      await transaction.update(booking).set({ status: "EXPIRED", updatedAt: new Date() }).where(and(
        eq(booking.organizationId, access.organizationId), eq(booking.staffId, person.id), inArray(booking.status, ["HELD", "PENDING_DEPOSIT"]), lte(booking.holdExpiresAt, new Date()),
      ));
      const depositAmountMinor = selectedService.depositType === "FIXED" ? selectedService.depositValue : Math.round(selectedService.priceMinor * selectedService.depositValue / 10_000);
      const idempotencyKey = randomUUID();
      const accessToken = createHmac("sha256", getEnv().BETTER_AUTH_SECRET).update(`booking-access:${access.organizationId}:${idempotencyKey}`).digest("base64url");
      const [inserted] = await transaction.insert(booking).values({
        organizationId: access.organizationId, serviceId: selectedService.id, staffId: person.id,
        reference: randomBytes(8).toString("hex").toUpperCase(), accessTokenHash: createHash("sha256").update(accessToken).digest("hex"),
        customerName: name, customerEmail: email.toLowerCase(), customerPhoneE164: phone || null,
        customerTimezone: person.timezone, providerTimezone: person.timezone, startsAt, endsAt,
        occupiedStartsAt: new Date(startsAt.getTime() - selectedService.bufferBeforeMinutes * 60_000),
        occupiedEndsAt: new Date(endsAt.getTime() + selectedService.bufferAfterMinutes * 60_000),
        serviceNameSnapshot: selectedService.name, priceMinor: selectedService.priceMinor, depositAmountMinor,
        currency: selectedService.currency, status: "CONFIRMED",
        depositStatus: form.get("depositCollected") === "on" || depositAmountMinor === 0 ? "PAID" : "PENDING",
        idempotencyKey,
      }).returning({ id: booking.id, version: booking.version });
      await enqueueTenantEvent(transaction, access.organizationId, "booking/confirmed", inserted.id, inserted.version);
    }, "serializable");
  } catch (error) {
    if (error instanceof Error && (error.message.includes("exclusion") || (error as Error & { code?: string }).code === "23P01")) fail("That time was just booked. Refresh and try another slot.");
    fail(error instanceof Error ? error.message : "Could not create the walk-in booking.");
  } finally {
    await redis.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", [lockKey], [lockToken]).catch(() => undefined);
  }
  revalidatePath(`/dashboard/${tenantSlug}/calendar`);
  revalidatePath(`/dashboard/${tenantSlug}/bookings`);
  redirect(`/dashboard/${tenantSlug}/calendar?created=1`);
}

export async function updateWorkspaceAction(form: FormData): Promise<void> {
  const tenantSlug = text(form, "tenantSlug");
  const parsed = z.object({ name: z.string().trim().min(2).max(160), slug: z.string().trim().min(1).max(63).regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/), timezone: z.string().trim().min(1).max(64), cancellationPolicy: z.string().trim().max(2000) })
    .safeParse({ name: text(form, "name"), slug: text(form, "slug"), timezone: text(form, "timezone"), cancellationPolicy: text(form, "cancellationPolicy") });
  if (!parsed.success || !validTimezone(parsed.data.timezone)) fail("Check the workspace settings.");
  let access;
  try { access = await requireTenantMember(tenantSlug, ["OWNER", "ADMIN"]); } catch { fail("You do not have permission to manage settings."); }
  try {
    await withTenant(access.organizationId, async (transaction) => {
      await transaction.update(organization).set({ name: parsed.data.name, slug: parsed.data.slug, defaultTimezone: parsed.data.timezone, cancellationPolicy: parsed.data.cancellationPolicy, updatedAt: new Date() }).where(eq(organization.id, access.organizationId));
      await transaction.update(tenantRoute).set({ slug: parsed.data.slug, updatedAt: new Date() }).where(eq(tenantRoute.organizationId, access.organizationId));
    });
  } catch { fail("That subdomain is already in use or these settings could not be saved."); }
  revalidatePath(`/dashboard/${tenantSlug}/settings`);
  redirect(`/dashboard/${parsed.data.slug}/settings?saved=1`);
}

function validTimezone(value: string): boolean { try { new Intl.DateTimeFormat("en", { timeZone: value }).format(); return true; } catch { return false; } }

export async function createInvitationAction(form: FormData): Promise<void> {
  const tenantSlug = text(form, "tenantSlug");
  const email = text(form, "email").toLowerCase();
  const role = z.enum(["ADMIN", "STAFF", "RECEPTIONIST"]).safeParse(text(form, "role"));
  if (!z.string().email().safeParse(email).success || !role.success) fail("Enter a valid email and role.");
  let access;
  try { access = await requireTenantMember(tenantSlug, ["OWNER", "ADMIN"]); } catch { fail("You do not have permission to invite team members."); }
  const env = getEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) fail("Email delivery must be configured before sending team invitations.");
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const inviteId = randomUUID();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60_000);
  await withTenant(access.organizationId, async (transaction) => {
    await transaction.insert(invitation).values({ id: inviteId, organizationId: access.organizationId, email, role: role.data, status: "PENDING", expiresAt, inviterId: access.session.user.id, tokenHash });
  });
  const origin = env.NODE_ENV === "production" ? `https://${env.APP_DOMAIN}` : `${env.BETTER_AUTH_URL ?? "http://localhost:3000"}`;
  const inviteUrl = `${origin}/invite?token=${encodeURIComponent(rawToken)}&tenant=${encodeURIComponent(tenantSlug)}`;
  const resend = new Resend(env.RESEND_API_KEY);
  const sent = await resend.emails.send({ from: env.EMAIL_FROM, to: email, subject: "You have a workspace invitation", text: `You have been invited to join ${tenantSlug} on Slotwise. Sign in or create an account with this email address, then open: ${inviteUrl}\n\nThis invitation expires in seven days.` });
  if (sent.error) fail("Could not send the invitation email.");
  revalidatePath(`/dashboard/${tenantSlug}/team`);
  redirect(`/dashboard/${tenantSlug}/team?invited=1`);
}

export async function acceptInvitationAction(form: FormData): Promise<void> {
  const token = text(form, "token");
  const tenantSlug = text(form, "tenantSlug");
  if (token.length < 32) redirect("/login");
  const current = await currentSession();
  if (!current) redirect(`/login?callbackURL=${encodeURIComponent(`/invite?tenant=${tenantSlug}&token=${token}`)}`);
  const organizationId = await resolveActiveTenant(tenantSlug);
  if (!organizationId) redirect("/dashboard");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  try {
    await withTenant(organizationId, async (transaction) => {
      const [invite] = await transaction.select().from(invitation).where(and(eq(invitation.organizationId, organizationId), eq(invitation.tokenHash, tokenHash), eq(invitation.status, "PENDING"))).limit(1).for("update");
      if (!invite || invite.expiresAt.getTime() <= Date.now() || invite.email.toLowerCase() !== current.user.email.toLowerCase()) throw new Error("Invitation invalid or email does not match.");
      const [existingMember] = await transaction.select({ id: organizationMember.id }).from(organizationMember)
        .where(and(eq(organizationMember.organizationId, organizationId), eq(organizationMember.userId, current.user.id))).limit(1);
      if (!existingMember) {
        await transaction.insert(organizationMember).values({ id: randomUUID(), organizationId, userId: current.user.id, role: invite.role });
        await transaction.insert(userWorkspaceIndex).values({ userId: current.user.id, organizationId, role: invite.role });
        if (invite.role === "STAFF") {
          const [workspace] = await transaction.select({ timezone: organization.defaultTimezone }).from(organization).where(eq(organization.id, organizationId)).limit(1);
          if (workspace) await transaction.insert(staff).values({ organizationId, userId: current.user.id, displayName: current.user.name, timezone: workspace.timezone, active: true });
        }
      }
      await transaction.update(invitation).set({ status: "ACCEPTED" }).where(eq(invitation.id, invite.id));
    }, "serializable", current.user.id);
  } catch { redirect(`/invite?tenant=${encodeURIComponent(tenantSlug)}&error=invalid`); }
  revalidatePath("/dashboard");
  redirect(`/dashboard/${tenantSlug}`);
}

export async function createConnectOnboardingAction(form: FormData): Promise<void> {
  const tenantSlug = text(form, "tenantSlug");
  const country = text(form, "country").toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) fail("Choose a valid two-letter business country code.");
  let access;
  try { access = await requireTenantMember(tenantSlug, ["OWNER"]); } catch { fail("Only the workspace owner can manage payouts."); }
  const state = await withTenant(access.organizationId, async (transaction) => {
    const [workspace] = await transaction.select({ id: organization.id, name: organization.name, stripeAccountId: organization.stripeAccountId }).from(organization).where(eq(organization.id, access.organizationId)).limit(1);
    if (!workspace) throw new Error("Workspace missing");
    return workspace;
  });
  const stripe = getStripe();
  let accountId = state.stripeAccountId;
  if (!accountId) {
    const account = await stripe.accounts.create({ type: "express", country, email: access.session.user.email,
      business_profile: { name: state.name }, capabilities: { card_payments: { requested: true }, transfers: { requested: true } } },
      { idempotencyKey: `connect-account-${access.organizationId}` });
    accountId = account.id;
    await withTenant(access.organizationId, async (transaction) => {
      await transaction.update(organization).set({ stripeAccountId: accountId, updatedAt: new Date() }).where(eq(organization.id, access.organizationId));
      await transaction.update(tenantRoute).set({ stripeAccountId: accountId, updatedAt: new Date() }).where(eq(tenantRoute.organizationId, access.organizationId));
    });
  }
  const env = getEnv();
  const base = env.NODE_ENV === "production" ? `https://${env.APP_DOMAIN}` : (env.BETTER_AUTH_URL ?? "http://localhost:3000");
  const link = await stripe.accountLinks.create({ account: accountId, refresh_url: `${base}/dashboard/${tenantSlug}/payouts?refresh=1`, return_url: `${base}/dashboard/${tenantSlug}/payouts?connected=1`, type: "account_onboarding" });
  redirect(link.url);
}
