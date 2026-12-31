import { and, asc, eq } from "drizzle-orm";
import { Inngest } from "inngest";
import { Resend } from "resend";

import { createHmac } from "node:crypto";

import { booking, organization, outboxEvent, reminderSchedule, staff } from "@/db/schema";
import { expireTenantHolds } from "@/lib/booking-expiry";
import { listActiveOrganizations, listCalendarConnections, syncBookingToCalendars, syncCalendarConnection } from "@/lib/calendar-sync";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { withTenant } from "@/lib/tenant-db";

const env = getEnv();
export const inngest = new Inngest({
  id: "appointment-booking-saas",
  ...(env.INNGEST_EVENT_KEY ? { eventKey: env.INNGEST_EVENT_KEY } : {}),
});

type BookingEvent = { organizationId: string; bookingId: string; version: number };

const reminderFunction = inngest.createFunction(
  { id: "send-booking-reminders", retries: 5 },
  [{ event: "booking/confirmed" }, { event: "booking/rescheduled" }, { event: "booking/cancelled" }],
  async ({ event, step }) => {
    const { organizationId, bookingId, version } = event.data as BookingEvent;
    const info = await step.run("load-booking", async () => withTenant(organizationId, async (transaction) => {
      const [item] = await transaction.select({
        id: booking.id, reference: booking.reference, version: booking.version, status: booking.status,
        startsAt: booking.startsAt, customerName: booking.customerName, customerEmail: booking.customerEmail,
        customerPhone: booking.customerPhoneE164, serviceName: booking.serviceNameSnapshot,
        providerTimezone: booking.providerTimezone, depositStatus: booking.depositStatus,
        organizationName: organization.name, cancellationPolicy: organization.cancellationPolicy,
        staffName: staff.displayName,
      }).from(booking).innerJoin(organization, eq(booking.organizationId, organization.id))
        .innerJoin(staff, eq(booking.staffId, staff.id)).where(eq(booking.id, bookingId)).limit(1);
      return item ?? null;
    }));

    if (!info) return { skipped: "booking no longer exists" };
    if (event.name === "booking/cancelled") {
      if (info.status !== "CANCELLED") return { skipped: "booking is no longer cancelled" };
      await step.run("cancel-persisted-reminder-schedules", async () => withTenant(organizationId, async (transaction) => {
        await transaction.update(reminderSchedule).set({ status: "CANCELLED", updatedAt: new Date() })
          .where(and(eq(reminderSchedule.bookingId, bookingId), eq(reminderSchedule.status, "SCHEDULED")));
        return { cancelled: true };
      }));
      return { cancelled: true };
    }
    if (info.status !== "CONFIRMED" || info.version !== version) return { skipped: "booking changed before reminder scheduling" };
    const startsAt = new Date(info.startsAt);

    const channels: Array<"EMAIL" | "SMS"> = [];
    if (env.RESEND_API_KEY && env.EMAIL_FROM) channels.push("EMAIL");
    if (info.customerPhone && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER) channels.push("SMS");
    if (channels.length === 0) return { skipped: "no reminder delivery channel is configured" };
    const offsets = [24 * 60, 2 * 60];
    await step.run("persist-reminder-schedules", async () => withTenant(organizationId, async (transaction) => {
      for (const offsetMinutes of offsets) {
        const dueAt = new Date(startsAt.getTime() - offsetMinutes * 60_000);
        if (dueAt <= new Date()) continue;
        for (const channel of channels) {
          await transaction.insert(reminderSchedule).values({ organizationId, bookingId, channel, offsetMinutes, dueAt, status: "SCHEDULED" })
            .onConflictDoUpdate({ target: [reminderSchedule.bookingId, reminderSchedule.channel, reminderSchedule.offsetMinutes], set: { dueAt, status: "SCHEDULED", providerMessageId: null, updatedAt: new Date() } });
        }
      }
      return { scheduled: true };
    }));

    for (const offsetMinutes of offsets) {
      const dueAt = new Date(startsAt.getTime() - offsetMinutes * 60_000);
      if (dueAt <= new Date()) continue;
      await step.sleepUntil(`wait-${version}-${offsetMinutes}`, dueAt);
      const stillCurrent = await step.run(`verify-${version}-${offsetMinutes}`, async () => withTenant(organizationId, async (transaction) => {
        const [current] = await transaction.select({ status: booking.status, version: booking.version }).from(booking).where(eq(booking.id, bookingId)).limit(1);
        return current?.status === "CONFIRMED" && current.version === version;
      }));
      if (!stillCurrent) continue;

      for (const channel of channels) {
        await step.run(`deliver-${version}-${offsetMinutes}-${channel.toLowerCase()}`, async () => {
          const text = `${info.serviceName} with ${info.staffName} at ${info.organizationName} is scheduled for ${new Intl.DateTimeFormat("en", { dateStyle: "full", timeStyle: "short", timeZone: info.providerTimezone }).format(startsAt)} (${info.providerTimezone}). Booking reference: ${info.reference}.`;
          let providerMessageId: string | null = null;
          if (channel === "EMAIL") {
            if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new Error("Reminder email delivery is not configured.");
            const resend = new Resend(env.RESEND_API_KEY);
            const result = await resend.emails.send({ from: env.EMAIL_FROM, to: info.customerEmail, subject: `Appointment reminder · ${info.organizationName}`, text }, { idempotencyKey: `reminder-${bookingId}-${version}-${offsetMinutes}-email` });
            if (result.error) throw new Error("Email provider rejected reminder delivery.");
            providerMessageId = result.data?.id ?? null;
          } else {
            const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64");
            const body = new URLSearchParams({ From: env.TWILIO_FROM_NUMBER!, To: info.customerPhone!, Body: text });
            const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
              method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" }, body,
            });
            const data = await response.json() as { sid?: string };
            if (!response.ok) throw new Error("SMS provider rejected reminder delivery.");
            providerMessageId = data.sid ?? null;
          }
          await withTenant(organizationId, (transaction) => transaction.update(reminderSchedule)
            .set({ status: "SENT", providerMessageId, updatedAt: new Date() })
            .where(and(eq(reminderSchedule.bookingId, bookingId), eq(reminderSchedule.channel, channel), eq(reminderSchedule.offsetMinutes, offsetMinutes))));
          return { sent: true };
        });
      }
    }
    return { remindersProcessed: true };
  },
);

const bookingCalendarFunction = inngest.createFunction(
  { id: "sync-confirmed-bookings-to-calendar", retries: 8 },
  [{ event: "booking/confirmed" }, { event: "booking/rescheduled" }, { event: "booking/cancelled" }],
  async ({ event, step }) => {
    const data = event.data as BookingEvent;
    await step.run("sync-booking-calendar-events", () => syncBookingToCalendars(data.organizationId, data.bookingId));
    return { synchronized: true };
  },
);

const bookingEmailFunction = inngest.createFunction(
  { id: "send-booking-update-email", retries: 5 },
  [{ event: "booking/confirmed" }, { event: "booking/rescheduled" }, { event: "booking/cancelled" }],
  async ({ event, step }) => {
    const { organizationId, bookingId, version } = event.data as BookingEvent;
    const details = await step.run("load-booking-email-details", async () => withTenant(organizationId, async (transaction) => {
      const [item] = await transaction.select({ reference: booking.reference, idempotencyKey: booking.idempotencyKey,
        status: booking.status, depositStatus: booking.depositStatus, startsAt: booking.startsAt,
        customerName: booking.customerName, customerEmail: booking.customerEmail, serviceName: booking.serviceNameSnapshot,
        staffName: staff.displayName, providerTimezone: booking.providerTimezone, tenantSlug: organization.slug,
      }).from(booking).innerJoin(organization, eq(booking.organizationId, organization.id)).innerJoin(staff, eq(booking.staffId, staff.id))
        .where(eq(booking.id, bookingId)).limit(1);
      return item ?? null;
    }));
    if (!details) return { skipped: "booking not found" };
    const eventName = event.name as "booking/confirmed" | "booking/rescheduled" | "booking/cancelled";
    if (eventName !== "booking/cancelled" && (details.status !== "CONFIRMED" || details.idempotencyKey.length === 0)) return { skipped: "booking is no longer confirmed" };
    if (eventName === "booking/cancelled" && details.status !== "CANCELLED") return { skipped: "booking is not cancelled" };
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return { skipped: "email is not configured" };
    const token = createHmac("sha256", env.BETTER_AUTH_SECRET).update(`booking-access:${organizationId}:${details.idempotencyKey}`).digest("base64url");
    const baseUrl = env.NODE_ENV === "production" ? `https://${details.tenantSlug}.${env.APP_DOMAIN}` : `http://${details.tenantSlug}.localhost:3000`;
    const managementUrl = `${baseUrl}/booking/${encodeURIComponent(details.reference)}?token=${encodeURIComponent(token)}`;
    const when = new Intl.DateTimeFormat("en", { dateStyle: "full", timeStyle: "short", timeZone: details.providerTimezone }).format(new Date(details.startsAt));
    const subject = eventName === "booking/cancelled" ? `Appointment cancelled · ${details.tenantSlug}` : eventName === "booking/rescheduled" ? `Appointment updated · ${details.tenantSlug}` : `Appointment confirmed · ${details.tenantSlug}`;
    const statusLine = eventName === "booking/cancelled" ? `Deposit status: ${details.depositStatus.toLowerCase()}.` : `Provider time: ${when} (${details.providerTimezone}).`;
    const text = `Hello ${details.customerName},\n\n${eventName === "booking/cancelled" ? "Your appointment was cancelled." : eventName === "booking/rescheduled" ? "Your appointment was rescheduled." : "Your appointment is confirmed."}\n${details.serviceName} with ${details.staffName}.\n${statusLine}\n\nBooking reference: ${details.reference}\nManage your booking: ${managementUrl}`;
    const resend = new Resend(env.RESEND_API_KEY);
    const result = await step.run(`send-${eventName.replace("/", "-")}-${version}`, async () => resend.emails.send({ from: env.EMAIL_FROM!, to: details.customerEmail, subject, text }, { idempotencyKey: `booking-email-${bookingId}-${eventName}-${version}` }));
    if (result.error) throw new Error("Email provider rejected booking update.");
    return { sent: true };
  },
);

const calendarBusySyncFunction = inngest.createFunction(
  { id: "sync-external-calendar-busy-times", retries: 3 },
  { cron: "*/5 * * * *" },
  async ({ step }) => {
    const organizations = await step.run("list-active-workspaces", listActiveOrganizations);
    let synced = 0;
    for (const organizationId of organizations) {
      const connections = await step.run(`list-connections-${organizationId}`, () => listCalendarConnections(organizationId));
      for (const connection of connections) {
        await step.run(`sync-calendar-${connection.id}`, async () => {
          await syncCalendarConnection(organizationId, connection.id);
          return { synced: true };
        });
        synced += 1;
      }
    }
    return { synced };
  },
);

const syncNewCalendar = inngest.createFunction(
  { id: "initial-calendar-busy-sync", retries: 5 },
  { event: "calendar/connected" },
  async ({ event, step }) => {
    const data = event.data as { organizationId: string; connectionId: string };
    await step.run("sync-new-calendar", () => syncCalendarConnection(data.organizationId, data.connectionId));
    return { synchronized: true };
  },
);

const outboxDispatcher = inngest.createFunction(
  { id: "dispatch-transactional-outbox", retries: 3 },
  { cron: "* * * * *" },
  async ({ step }) => {
    const organizations = await step.run("outbox-list-workspaces", listActiveOrganizations);
    let sent = 0;
    for (const organizationId of organizations) {
      const pending = await step.run(`outbox-pending-${organizationId}`, async () => withTenant(organizationId, (transaction) => transaction.select()
        .from(outboxEvent).where(eq(outboxEvent.status, "PENDING")).orderBy(asc(outboxEvent.createdAt)).limit(50)));
      for (const event of pending) {
        await step.run(`outbox-dispatch-${event.id}`, async () => {
          try {
            await inngest.send({ id: event.id, name: event.eventName, data: event.payload });
            await withTenant(organizationId, (transaction) => transaction.update(outboxEvent)
              .set({ status: "SENT", sentAt: new Date(), attempts: event.attempts + 1 })
              .where(and(eq(outboxEvent.id, event.id), eq(outboxEvent.status, "PENDING"))));
            return { sent: true };
          } catch (error) {
            await withTenant(organizationId, (transaction) => transaction.update(outboxEvent)
              .set({ attempts: event.attempts + 1 }).where(eq(outboxEvent.id, event.id)));
            logger.error({ outboxEventId: event.id, errorType: error instanceof Error ? error.name : "UnknownError" }, "Could not dispatch background event");
            return { sent: false };
          }
        });
        sent += 1;
      }
    }
    return { processed: sent };
  },
);

const bookingHoldExpiry = inngest.createFunction(
  { id: "expire-booking-payment-holds", retries: 3 },
  { cron: "* * * * *" },
  async ({ step }) => {
    const organizations = await step.run("expiry-list-workspaces", listActiveOrganizations);
    let expired = 0;
    for (const organizationId of organizations) {
      const result = await step.run(`expire-holds-${organizationId}`, () => expireTenantHolds(organizationId));
      expired += result;
    }
    return { expired };
  },
);

export const backgroundFunctions = [reminderFunction, bookingCalendarFunction, bookingEmailFunction, calendarBusySyncFunction, syncNewCalendar, outboxDispatcher, bookingHoldExpiry];

export async function publishBookingEvent(name: "booking/confirmed" | "booking/rescheduled" | "booking/cancelled", data: BookingEvent): Promise<void> {
  if (!env.INNGEST_EVENT_KEY && env.NODE_ENV === "production") {
    logger.error({ eventName: name, bookingId: data.bookingId }, "Inngest event key is not configured");
    return;
  }
  await inngest.send({ name, data });
}
