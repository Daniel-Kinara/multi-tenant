import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";

import { calendarConnection, staff } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { requireTenantMember } from "@/lib/tenancy";
import { withTenant } from "@/lib/tenant-db";

export default async function IntegrationsPage({ params, searchParams }: { params: Promise<{ tenantSlug: string }>; searchParams: Promise<{ calendar?: string }> }) {
  const { tenantSlug } = await params;
  const query = await searchParams;
  let access;
  try { access = await requireTenantMember(tenantSlug); } catch { notFound(); }
  const data = await withTenant(access.organizationId, async (transaction) => {
    const people = await transaction.select({ id: staff.id, name: staff.displayName, userId: staff.userId }).from(staff)
      .where(and(eq(staff.organizationId, access.organizationId), eq(staff.active, true))).orderBy(asc(staff.displayName));
    const visiblePeople = access.member.role === "STAFF" ? people.filter((person) => person.userId === access.session.user.id) : people;
    const connections = await transaction.select({ id: calendarConnection.id, provider: calendarConnection.provider,
      account: calendarConnection.externalAccountId, staffName: staff.displayName, updatedAt: calendarConnection.updatedAt })
      .from(calendarConnection).innerJoin(staff, eq(calendarConnection.staffId, staff.id)).where(eq(calendarConnection.organizationId, access.organizationId));
    return { people: visiblePeople, connections };
  });
  const env = getEnv();
  const canConnectGoogle = Boolean(env.GOOGLE_CALENDAR_CLIENT_ID && env.GOOGLE_CALENDAR_CLIENT_SECRET && env.TOKEN_ENCRYPTION_KEY);
  const canConnectMicrosoft = Boolean(env.MICROSOFT_CALENDAR_CLIENT_ID && env.MICROSOFT_CALENDAR_CLIENT_SECRET && env.TOKEN_ENCRYPTION_KEY);
  return <div className="space-y-6"><div><p className="text-sm font-medium text-brand">Calendar and notifications</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Integrations</h1><p className="mt-2 text-sm text-muted">Busy-time sync runs on a durable schedule; confirmed appointments are written to connected calendars.</p></div>{query.calendar && <p className={`rounded-xl px-4 py-3 text-sm ${query.calendar === "connected" ? "bg-emerald-50 text-brand-strong" : "bg-amber-50 text-amber-900"}`}>{query.calendar === "connected" ? "Calendar connected. Initial busy-time sync has been queued." : `Calendar connection status: ${query.calendar.replaceAll("-", " ")}.`}</p>}
    <section className="grid gap-4 lg:grid-cols-2">{(["google", "microsoft"] as const).map((provider) => { const configured = provider === "google" ? canConnectGoogle : canConnectMicrosoft; const title = provider === "google" ? "Google Calendar" : "Microsoft Outlook"; return <article key={provider} className="rounded-3xl border border-line bg-white p-5"><h2 className="font-semibold">{title}</h2><p className="mt-1 text-sm text-muted">OAuth tokens are encrypted at rest. Busy intervals refresh every five minutes.</p>{configured && data.people.length ? <div className="mt-4 space-y-2">{data.people.map((person) => <form key={person.id} method="get" action={`/api/integrations/calendar/${provider}/start`}><input type="hidden" name="tenantSlug" value={tenantSlug}/><input type="hidden" name="staffId" value={person.id}/><button className="focus-ring inline-flex w-full items-center justify-between rounded-xl border border-line px-3 py-2.5 text-left text-sm font-medium hover:bg-canvas"><span>Connect calendar for {person.name}</span><span aria-hidden="true">→</span></button></form>)}</div> : <p className="mt-4 rounded-xl bg-canvas px-3 py-2.5 text-xs text-muted">{configured ? "Add an active staff member to connect a calendar." : "Provider OAuth credentials and a token encryption key are required."}</p>}</article>; })}</section>
    <section className="overflow-hidden rounded-3xl border border-line bg-white"><div className="border-b border-line px-5 py-4"><h2 className="font-semibold">Connected calendars</h2></div>{data.connections.length ? <div className="divide-y divide-line">{data.connections.map((connection) => <div key={connection.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><div><p className="text-sm font-semibold">{connection.provider === "GOOGLE" ? "Google Calendar" : "Microsoft Outlook"} · {connection.staffName}</p><p className="mt-1 text-xs text-muted">Account {connection.account}</p></div><span className="text-xs text-muted">Updated {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(connection.updatedAt)}</span></div>)}</div> : <p className="px-5 py-10 text-center text-sm text-muted">No calendars are connected.</p>}</section>
    <section className="rounded-2xl border border-line bg-white p-5"><h2 className="font-semibold">Reminders</h2><p className="mt-1 text-sm text-muted">Durable reminder workflows send email 24 hours and 2 hours before confirmed bookings. SMS runs when a customer provides a phone number and Twilio is configured.</p><p className="mt-3 text-xs text-muted">Email sender: {env.EMAIL_FROM ?? "not configured"} · SMS: {env.TWILIO_ACCOUNT_SID ? "configured" : "not configured"}</p></section></div>;
}
