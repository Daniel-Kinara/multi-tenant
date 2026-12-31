import { and, eq, gt, lt, sql } from "drizzle-orm";

import { booking, calendarBookingEvent, calendarBusyInterval, calendarConnection, staff, tenantRoute } from "@/db/schema";
import { decryptCalendarToken, encryptCalendarToken } from "@/lib/calendar-crypto";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { withTenant } from "@/lib/tenant-db";

type GoogleTokenResponse = { access_token: string; refresh_token?: string; expires_in?: number };
type GoogleEvent = { id?: string; status?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } };
type GraphEvent = { id?: string; isCancelled?: boolean; start?: { dateTime?: string }; end?: { dateTime?: string } };

async function refreshedAccessToken(connection: { provider: string; encryptedAccessToken: Buffer; encryptedRefreshToken: Buffer | null; expiresAt: Date | null }): Promise<{ token: string; expiresAt: Date | null; refreshToken: string | null }> {
  const accessToken = decryptCalendarToken(connection.encryptedAccessToken);
  if (!connection.expiresAt || connection.expiresAt.getTime() > Date.now() + 120_000) {
    return { token: accessToken, expiresAt: connection.expiresAt, refreshToken: connection.encryptedRefreshToken ? decryptCalendarToken(connection.encryptedRefreshToken) : null };
  }
  if (!connection.encryptedRefreshToken) throw new Error("Calendar authorization expired and no refresh token is available.");
  const env = getEnv();
  const refreshToken = decryptCalendarToken(connection.encryptedRefreshToken);
  const isGoogle = connection.provider === "GOOGLE";
  const clientId = isGoogle ? env.GOOGLE_CALENDAR_CLIENT_ID : env.MICROSOFT_CALENDAR_CLIENT_ID;
  const clientSecret = isGoogle ? env.GOOGLE_CALENDAR_CLIENT_SECRET : env.MICROSOFT_CALENDAR_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("Calendar OAuth credentials are not configured.");
  const body = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" });
  if (!isGoogle) body.set("scope", "offline_access Calendars.ReadWrite User.Read");
  const url = isGoogle ? "https://oauth2.googleapis.com/token" : "https://login.microsoftonline.com/common/oauth2/v2.0/token";
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, cache: "no-store" });
  const data = await response.json() as GoogleTokenResponse;
  if (!response.ok || !data.access_token) throw new Error("Calendar token refresh failed.");
  return { token: data.access_token, expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null, refreshToken: data.refresh_token ?? refreshToken };
}

function interval(event: GoogleEvent | GraphEvent): { id: string; startsAt: Date; endsAt: Date } | null {
  const id = event.id;
  const startText = "dateTime" in (event.start ?? {}) ? event.start?.dateTime : (event.start as { date?: string } | undefined)?.date;
  const endText = "dateTime" in (event.end ?? {}) ? event.end?.dateTime : (event.end as { date?: string } | undefined)?.date;
  if (!id || !startText || !endText) return null;
  const startsAt = new Date(startText);
  const endsAt = new Date(endText);
  return Number.isFinite(startsAt.getTime()) && startsAt < endsAt ? { id, startsAt, endsAt } : null;
}

async function getConnection(organizationId: string, connectionId: string) {
  return withTenant(organizationId, async (transaction) => {
    const [item] = await transaction.select().from(calendarConnection).innerJoin(staff, eq(calendarConnection.staffId, staff.id))
      .where(and(eq(calendarConnection.id, connectionId), eq(calendarConnection.organizationId, organizationId))).limit(1);
    return item ? { connection: item.calendar_connection, staff: item.staff } : null;
  });
}

async function connectionToken(organizationId: string, connectionId: string, connection: typeof calendarConnection.$inferSelect): Promise<string> {
  const refreshed = await refreshedAccessToken(connection);
  if (refreshed.token !== decryptCalendarToken(connection.encryptedAccessToken)) {
    await withTenant(organizationId, async (transaction) => transaction.update(calendarConnection).set({
      encryptedAccessToken: encryptCalendarToken(refreshed.token),
      ...(refreshed.refreshToken ? { encryptedRefreshToken: encryptCalendarToken(refreshed.refreshToken) } : {}),
      expiresAt: refreshed.expiresAt,
      updatedAt: new Date(),
    }).where(eq(calendarConnection.id, connectionId)));
  }
  return refreshed.token;
}

async function fetchExternalEvents(provider: string, calendarId: string, token: string, from: Date, through: Date): Promise<Array<{ id: string; startsAt: Date; endsAt: Date }>> {
  const result: Array<{ id: string; startsAt: Date; endsAt: Date }> = [];
  if (provider === "GOOGLE") {
    let next: string | null = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${new URLSearchParams({ timeMin: from.toISOString(), timeMax: through.toISOString(), singleEvents: "true", showDeleted: "true", maxResults: "2500" })}`;
    while (next) {
      const response: Response = await fetch(next, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const data = await response.json() as { items?: GoogleEvent[]; nextPageToken?: string };
      if (!response.ok) throw new Error("Google Calendar busy-time sync failed.");
      for (const item of data.items ?? []) if (item.status !== "cancelled") { const range = interval(item); if (range) result.push(range); }
      const parsedUrl: URL = new URL(next);
      next = data.nextPageToken ? `${parsedUrl.origin}${parsedUrl.pathname}?${new URLSearchParams({ timeMin: from.toISOString(), timeMax: through.toISOString(), singleEvents: "true", showDeleted: "true", maxResults: "2500", pageToken: data.nextPageToken })}` : null;
    }
  } else {
    let next: string | null = `https://graph.microsoft.com/v1.0/me/calendarView?${new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: through.toISOString(), "$top": "500" })}`;
    while (next) {
      const response: Response = await fetch(next, { headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.timezone="UTC"' }, cache: "no-store" });
      const data = await response.json() as { value?: GraphEvent[]; "@odata.nextLink"?: string };
      if (!response.ok) throw new Error("Microsoft Calendar busy-time sync failed.");
      for (const item of data.value ?? []) if (!item.isCancelled) { const range = interval(item); if (range) result.push(range); }
      next = data["@odata.nextLink"] ?? null;
    }
  }
  return result;
}

export async function syncCalendarConnection(organizationId: string, connectionId: string): Promise<void> {
  const record = await getConnection(organizationId, connectionId);
  if (!record) return;
  const { connection, staff: person } = record;
  const token = await connectionToken(organizationId, connectionId, connection);
  const from = new Date(Date.now() - 7 * 24 * 60 * 60_000);
  const through = new Date(Date.now() + 90 * 24 * 60 * 60_000);
  const events = await fetchExternalEvents(connection.provider, connection.calendarId, token, from, through);
  await withTenant(organizationId, async (transaction) => {
    await transaction.delete(calendarBusyInterval).where(and(eq(calendarBusyInterval.connectionId, connectionId), lt(calendarBusyInterval.startsAt, through), gt(calendarBusyInterval.endsAt, from)));
    for (const event of events) await transaction.insert(calendarBusyInterval).values({
      organizationId, staffId: person.id, connectionId, externalEventId: event.id,
      startsAt: event.startsAt, endsAt: event.endsAt,
    }).onConflictDoUpdate({ target: [calendarBusyInterval.connectionId, calendarBusyInterval.externalEventId], set: { startsAt: event.startsAt, endsAt: event.endsAt, updatedAt: new Date() } });
  });
}

export async function syncBookingToCalendars(organizationId: string, bookingId: string): Promise<void> {
  const info = await withTenant(organizationId, async (transaction) => {
    const [item] = await transaction.select({ id: booking.id, staffId: booking.staffId, status: booking.status, startsAt: booking.startsAt, endsAt: booking.endsAt,
      serviceName: booking.serviceNameSnapshot, reference: booking.reference }).from(booking).where(eq(booking.id, bookingId)).limit(1);
    if (!item) return null;
    const connections = await transaction.select().from(calendarConnection).where(and(eq(calendarConnection.organizationId, organizationId), eq(calendarConnection.staffId, item.staffId)));
    return { item, connections };
  });
  if (!info) return;
  for (const connection of info.connections) {
    const token = await connectionToken(organizationId, connection.id, connection);
    const existing = await withTenant(organizationId, async (transaction) => {
      const [event] = await transaction.select().from(calendarBookingEvent).where(and(eq(calendarBookingEvent.bookingId, bookingId), eq(calendarBookingEvent.connectionId, connection.id))).limit(1);
      return event;
    });
    if (info.item.status !== "CONFIRMED") {
      if (existing) {
        const url = connection.provider === "GOOGLE"
          ? `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(connection.calendarId)}/events/${encodeURIComponent(existing.externalEventId)}`
          : `https://graph.microsoft.com/v1.0/me/calendar/events/${encodeURIComponent(existing.externalEventId)}`;
        const response = await fetch(url, { method: "DELETE", headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (!response.ok && response.status !== 404) throw new Error("Could not remove cancelled booking from calendar.");
        await withTenant(organizationId, (transaction) => transaction.delete(calendarBookingEvent).where(eq(calendarBookingEvent.id, existing.id)));
      }
      continue;
    }
    const body = connection.provider === "GOOGLE"
      ? { summary: `Appointment: ${info.item.serviceName}`, description: `Slotwise booking ${info.item.reference}`, start: { dateTime: info.item.startsAt.toISOString() }, end: { dateTime: info.item.endsAt.toISOString() } }
      : { subject: `Appointment: ${info.item.serviceName}`, body: { contentType: "text", content: `Slotwise booking ${info.item.reference}` }, start: { dateTime: info.item.startsAt.toISOString(), timeZone: "UTC" }, end: { dateTime: info.item.endsAt.toISOString(), timeZone: "UTC" } };
    const endpoint = connection.provider === "GOOGLE"
      ? `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(connection.calendarId)}/events${existing ? `/${encodeURIComponent(existing.externalEventId)}` : ""}`
      : `https://graph.microsoft.com/v1.0/me/calendar/events${existing ? `/${encodeURIComponent(existing.externalEventId)}` : ""}`;
    const response = await fetch(endpoint, { method: existing ? "PATCH" : "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    const data = await response.json() as { id?: string };
    if (!response.ok || !data.id) throw new Error("Could not sync booking to external calendar.");
    await withTenant(organizationId, async (transaction) => {
      await transaction.insert(calendarBookingEvent).values({ organizationId, bookingId, connectionId: connection.id, externalEventId: data.id! })
        .onConflictDoUpdate({ target: [calendarBookingEvent.bookingId, calendarBookingEvent.connectionId], set: { externalEventId: data.id!, updatedAt: new Date() } });
    });
  }
  logger.info({ bookingId, connections: info.connections.length }, "Booking calendar sync completed");
}

export async function listCalendarConnections(organizationId: string) {
  return withTenant(organizationId, (transaction) => transaction.select({ id: calendarConnection.id }).from(calendarConnection).where(eq(calendarConnection.organizationId, organizationId)));
}

export async function listActiveOrganizations(): Promise<string[]> {
  const { getDatabase } = await import("@/lib/db");
  return getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`set local role appointment_app`);
    const rows = await transaction.select({ organizationId: tenantRoute.organizationId }).from(tenantRoute).where(eq(tenantRoute.status, "ACTIVE"));
    return rows.map((row) => row.organizationId);
  });
}
