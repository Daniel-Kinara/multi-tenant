import { and, count, eq, gte, lt, sum } from "drizzle-orm";
import { ArrowUpRight, CalendarCheck2, CircleDollarSign, Clock3, UsersRound } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { booking, organization, staff } from "@/db/schema";
import { instantAfterDateEnd, instantForDateStart } from "@/lib/availability/engine";
import { requireTenantMember } from "@/lib/tenancy";
import { withTenant } from "@/lib/tenant-db";
import { Temporal } from "@js-temporal/polyfill";

type PageProps = { params: Promise<{ tenantSlug: string }> };

export default async function DashboardOverviewPage({ params }: PageProps) {
  const { tenantSlug } = await params;
  const access = await requireTenantMember(tenantSlug);
  const overview = await withTenant(access.organizationId, async (transaction) => {
    const [workspace] = await transaction.select({ name: organization.name, timezone: organization.defaultTimezone, currency: organization.currency }).from(organization).where(eq(organization.id, access.organizationId)).limit(1);
    if (!workspace) return null;
    const today = Temporal.Now.zonedDateTimeISO(workspace.timezone).toPlainDate().toString();
    const from = instantForDateStart(today, workspace.timezone);
    const through = instantAfterDateEnd(today, workspace.timezone);
    const [todayCount] = await transaction.select({ value: count() }).from(booking).where(and(eq(booking.organizationId, access.organizationId), gte(booking.startsAt, from), lt(booking.startsAt, through), eq(booking.status, "CONFIRMED")));
    const [upcomingCount] = await transaction.select({ value: count() }).from(booking).where(and(eq(booking.organizationId, access.organizationId), gte(booking.startsAt, new Date()), eq(booking.status, "CONFIRMED")));
    const [depositSum] = await transaction.select({ value: sum(booking.depositAmountMinor) }).from(booking).where(and(eq(booking.organizationId, access.organizationId), eq(booking.depositStatus, "PAID")));
    const nextBookings = await transaction.select({ id: booking.id, startsAt: booking.startsAt, customerName: booking.customerName, serviceName: booking.serviceNameSnapshot, status: booking.status, staffName: staff.displayName }).from(booking).innerJoin(staff, eq(booking.staffId, staff.id)).where(and(eq(booking.organizationId, access.organizationId), gte(booking.startsAt, new Date()), eq(booking.status, "CONFIRMED"))).orderBy(booking.startsAt).limit(6);
    return { workspace, today: todayCount.value, upcoming: upcomingCount.value, depositsMinor: Number(depositSum.value ?? 0), bookings: nextBookings };
  });
  if (!overview) notFound();

  const cards = [
    { title: "Confirmed today", value: String(overview.today), hint: new Intl.DateTimeFormat("en", { dateStyle: "full", timeZone: overview.workspace.timezone }).format(new Date()), icon: CalendarCheck2 },
    { title: "Upcoming", value: String(overview.upcoming), hint: "Confirmed appointments", icon: Clock3 },
    { title: "Deposits collected", value: new Intl.NumberFormat("en", { style: "currency", currency: overview.workspace.currency }).format(overview.depositsMinor / 100), hint: "All time · paid deposits", icon: CircleDollarSign },
    { title: "Workspace", value: overview.workspace.name, hint: overview.workspace.timezone, icon: UsersRound },
  ];

  return <div className="space-y-7"><div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-medium text-brand">Workspace overview</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Good day, {access.session.user.name.split(" ")[0]}.</h1><p className="mt-2 text-sm text-muted">Here’s what’s happening at {overview.workspace.name}.</p></div><Link href={`/dashboard/${tenantSlug}/bookings`} className="focus-ring dashboard-interactive inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-strong px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand">View bookings <ArrowUpRight size={16} /></Link></div>
    <section aria-label="Workspace statistics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(({ title, value, hint, icon: Icon }) => <article key={title} className="rounded-2xl border border-line bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm text-muted">{title}</p><span className="grid size-9 place-items-center rounded-xl bg-brand-soft text-brand"><Icon size={17} /></span></div><p className="mt-4 truncate text-2xl font-semibold tracking-tight">{value}</p><p className="mt-1 truncate text-xs text-muted">{hint}</p></article>)}</section>
    <section className="overflow-hidden rounded-3xl border border-line bg-white shadow-sm"><div className="flex items-center justify-between border-b border-line px-5 py-4 sm:px-6"><div><h2 className="font-semibold">Coming up</h2><p className="mt-1 text-xs text-muted">Your next confirmed appointments</p></div><Link className="focus-ring dashboard-interactive rounded-lg px-2 py-1 text-sm font-medium text-brand-strong hover:bg-brand-soft" href={`/dashboard/${tenantSlug}/calendar`}>Open calendar</Link></div>{overview.bookings.length ? <div className="divide-y divide-line">{overview.bookings.map((item) => <div key={item.id} className="grid gap-2 px-5 py-4 sm:grid-cols-[130px_1fr_160px_110px] sm:items-center sm:px-6"><div className="text-sm font-medium tabular-nums">{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: overview.workspace.timezone }).format(item.startsAt)}</div><div><p className="text-sm font-semibold">{item.serviceName}</p><p className="mt-0.5 text-xs text-muted">{item.customerName}</p></div><p className="text-xs text-muted">{item.staffName}</p><span className="w-fit rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-strong">{item.status.toLowerCase().replaceAll("_", " ")}</span></div>)}</div> : <div className="px-6 py-12 text-center"><p className="font-medium">No confirmed bookings yet</p><p className="mt-1 text-sm text-muted">Your next appointment will show here.</p></div>}</section>
  </div>;
}
