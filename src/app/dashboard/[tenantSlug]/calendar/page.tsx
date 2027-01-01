import { and, asc, eq, gte, lt } from "drizzle-orm";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Temporal } from "@js-temporal/polyfill";

import { booking, organization, service, staff } from "@/db/schema";
import { createWalkInBookingAction } from "@/lib/dashboard-actions";
import { instantAfterDateEnd, instantForDateStart } from "@/lib/availability/engine";
import { requireTenantMember } from "@/lib/tenancy";
import { withTenant } from "@/lib/tenant-db";

export default async function CalendarPage({ params, searchParams }: { params: Promise<{ tenantSlug: string }>; searchParams: Promise<{ week?: string }> }) {
  const { tenantSlug } = await params;
  const query = await searchParams;
  let access;
  try { access = await requireTenantMember(tenantSlug); } catch { notFound(); }
  const result = await withTenant(access.organizationId, async (transaction) => {
    const [workspace] = await transaction.select({ timezone: organization.defaultTimezone }).from(organization).where(eq(organization.id, access.organizationId)).limit(1);
    if (!workspace) return null;
    let week = Temporal.Now.zonedDateTimeISO(workspace.timezone).toPlainDate();
    if (query.week) { try { week = Temporal.PlainDate.from(query.week); } catch { /* use current week */ } }
    week = week.subtract({ days: week.dayOfWeek % 7 });
    const endDate = week.add({ days: 7 });
    const start = instantForDateStart(week.toString(), workspace.timezone);
    const end = instantForDateStart(endDate.toString(), workspace.timezone);
    const rows = await transaction.select({ id: booking.id, startsAt: booking.startsAt, endsAt: booking.endsAt, customerName: booking.customerName,
      serviceName: booking.serviceNameSnapshot, status: booking.status, staffName: staff.displayName })
      .from(booking).innerJoin(staff, eq(booking.staffId, staff.id)).where(and(
        eq(booking.organizationId, access.organizationId), gte(booking.startsAt, start), lt(booking.startsAt, end),
        ...(access.member.role === "STAFF" ? [eq(staff.userId, access.session.user.id)] : []),
      )).orderBy(asc(booking.startsAt));
    const people = await transaction.select({ id: staff.id, name: staff.displayName, userId: staff.userId }).from(staff)
      .where(and(eq(staff.organizationId, access.organizationId), eq(staff.active, true))).orderBy(asc(staff.displayName));
    const visiblePeople = access.member.role === "STAFF" ? people.filter((person) => person.userId === access.session.user.id) : people;
    const services = await transaction.select({ id: service.id, name: service.name }).from(service)
      .where(and(eq(service.organizationId, access.organizationId), eq(service.active, true))).orderBy(asc(service.name));
    return { timezone: workspace.timezone, week, endDate, rows, people: visiblePeople, services };
  });
  if (!result) notFound();
  const previous = result.week.subtract({ days: 7 }).toString();
  const next = result.week.add({ days: 7 }).toString();
  const startLabel = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: result.timezone }).format(instantForDateStart(result.week.toString(), result.timezone));
  const endLabel = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: result.timezone }).format(instantAfterDateEnd(result.endDate.subtract({ days: 1 }).toString(), result.timezone));
  const days = Array.from({ length: 7 }, (_, index) => result.week.add({ days: index }));
  return <div className="space-y-6"><div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-medium text-brand">Team schedule</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Calendar</h1><p className="mt-2 text-sm text-muted">{startLabel} – {endLabel} · {result.timezone}</p></div><div className="flex gap-2"><Link href={`/dashboard/${tenantSlug}/calendar?week=${previous}`} className="focus-ring grid size-10 place-items-center rounded-xl border border-line bg-white" aria-label="Previous week"><ChevronLeft size={18}/></Link><Link href={`/dashboard/${tenantSlug}/calendar`} className="focus-ring inline-flex items-center gap-2 rounded-xl border border-line bg-white px-3 text-sm font-medium"><CalendarDays size={16}/>Today</Link><Link href={`/dashboard/${tenantSlug}/calendar?week=${next}`} className="focus-ring grid size-10 place-items-center rounded-xl border border-line bg-white" aria-label="Next week"><ChevronRight size={18}/></Link></div></div>
    {result.people.length > 0 && result.services.length > 0 && <details className="rounded-2xl border border-line bg-white"><summary className="focus-ring cursor-pointer list-none px-5 py-4 text-sm font-semibold">Create a walk-in appointment</summary><form action={createWalkInBookingAction} className="grid gap-3 border-t border-line p-5 sm:grid-cols-2"><input type="hidden" name="tenantSlug" value={tenantSlug}/><label className="text-sm font-medium">Service<select name="serviceId" required className="focus-ring mt-2 w-full rounded-xl border border-line bg-white px-3 py-2.5">{result.services.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="text-sm font-medium">Provider<select name="staffId" required className="focus-ring mt-2 w-full rounded-xl border border-line bg-white px-3 py-2.5">{result.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label className="text-sm font-medium">Date<input name="date" type="date" required className="focus-ring mt-2 w-full rounded-xl border border-line px-3 py-2.5"/></label><label className="text-sm font-medium">Provider local time<input name="time" type="time" required className="focus-ring mt-2 w-full rounded-xl border border-line px-3 py-2.5"/></label><label className="text-sm font-medium">Customer name<input name="name" required maxLength={160} className="focus-ring mt-2 w-full rounded-xl border border-line px-3 py-2.5"/></label><label className="text-sm font-medium">Customer email<input name="email" required type="email" className="focus-ring mt-2 w-full rounded-xl border border-line px-3 py-2.5"/></label><label className="text-sm font-medium">Customer phone (optional)<input name="phone" type="tel" placeholder="+254712345678" className="focus-ring mt-2 w-full rounded-xl border border-line px-3 py-2.5"/></label><label className="mt-6 flex items-center gap-2 text-sm"><input name="depositCollected" type="checkbox"/>Deposit collected in person</label><div className="sm:col-span-2"><button className="focus-ring rounded-xl bg-brand-strong px-4 py-2.5 text-sm font-semibold text-white">Create appointment</button></div></form></details>}
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-7">{days.map((date) => { const dayStart = instantForDateStart(date.toString(), result.timezone); const dayEnd = instantForDateStart(date.add({ days: 1 }).toString(), result.timezone); const events = result.rows.filter((row) => row.startsAt >= dayStart && row.startsAt < dayEnd); const title = new Intl.DateTimeFormat("en", { weekday: "short", day: "numeric", month: "short", timeZone: result.timezone }).format(dayStart); return <section key={date.toString()} className="min-h-48 rounded-2xl border border-line bg-white p-3"><h2 className="border-b border-line pb-3 text-sm font-semibold">{title}</h2><div className="mt-3 space-y-2">{events.length ? events.map((event) => <article key={event.id} className="rounded-xl bg-canvas p-3"><p className="text-xs font-semibold tabular-nums">{new Intl.DateTimeFormat("en", { timeStyle: "short", timeZone: result.timezone }).format(event.startsAt)}–{new Intl.DateTimeFormat("en", { timeStyle: "short", timeZone: result.timezone }).format(event.endsAt)}</p><p className="mt-1 truncate text-xs font-medium">{event.customerName}</p><p className="mt-1 truncate text-[11px] text-muted">{event.serviceName} · {event.staffName}</p><span className="mt-2 inline-flex rounded-full border border-line bg-white px-2 py-0.5 text-[10px] text-muted">{event.status.toLowerCase().replaceAll("_", " ")}</span></article>) : <p className="py-3 text-xs text-muted">No appointments</p>}</div></section>; })}</div></div>;
}
