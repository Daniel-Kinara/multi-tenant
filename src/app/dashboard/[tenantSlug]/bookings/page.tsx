import { and, desc, eq, ilike, or } from "drizzle-orm";
import { Search } from "lucide-react";
import { notFound } from "next/navigation";

import { booking, organization, staff } from "@/db/schema";
import { updateBookingAction } from "@/lib/dashboard-actions";
import { requireTenantMember } from "@/lib/tenancy";
import { withTenant } from "@/lib/tenant-db";

type Props = { params: Promise<{ tenantSlug: string }>; searchParams: Promise<{ q?: string }> };

export default async function BookingsPage({ params, searchParams }: Props) {
  const { tenantSlug } = await params;
  const { q } = await searchParams;
  let access;
  try { access = await requireTenantMember(tenantSlug); } catch { notFound(); }
  const data = await withTenant(access.organizationId, async (transaction) => {
    const [workspace] = await transaction.select({ name: organization.name, timezone: organization.defaultTimezone, currency: organization.currency }).from(organization).where(eq(organization.id, access.organizationId)).limit(1);
    const search = q?.trim() ? `%${q.trim().replaceAll("%", "\\%").replaceAll("_", "\\_")}%` : null;
    const rows = await transaction.select({ id: booking.id, reference: booking.reference, startsAt: booking.startsAt, customerName: booking.customerName,
      customerEmail: booking.customerEmail, serviceName: booking.serviceNameSnapshot, status: booking.status,
      depositStatus: booking.depositStatus, depositAmountMinor: booking.depositAmountMinor, currency: booking.currency, staffName: staff.displayName })
      .from(booking).innerJoin(staff, eq(booking.staffId, staff.id)).where(and(
        eq(booking.organizationId, access.organizationId),
        ...(access.member.role === "STAFF" ? [eq(staff.userId, access.session.user.id)] : []),
        ...(search ? [or(ilike(booking.customerName, search), ilike(booking.customerEmail, search), ilike(booking.reference, search))!] : []),
      )).orderBy(desc(booking.startsAt)).limit(100);
    return { workspace, rows };
  });
  if (!data.workspace) notFound();
  const money = (value: number, currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).format(value / 100);
  return <div className="space-y-6"><div><p className="text-sm font-medium text-brand">Operations</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Bookings</h1><p className="mt-2 text-sm text-muted">Review deposits, appointment status, and customer details.</p></div><form className="flex max-w-lg gap-2"><label className="relative flex-1"><span className="sr-only">Search bookings</span><Search size={16} className="absolute left-3 top-3.5 text-muted"/><input name="q" defaultValue={q} placeholder="Search name, email, or reference" className="focus-ring w-full rounded-xl border border-line bg-white py-3 pl-9 pr-3 text-sm"/></label><button className="focus-ring rounded-xl border border-line bg-white px-4 text-sm font-medium">Search</button></form>
    {data.rows.length ? <div className="overflow-x-auto rounded-2xl border border-line bg-white"><table className="w-full min-w-[900px] border-collapse text-left"><thead className="bg-canvas text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-3">Appointment</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Service / staff</th><th className="px-4 py-3">Deposit</th><th className="px-4 py-3">Status / actions</th></tr></thead><tbody className="divide-y divide-line">{data.rows.map((row) => <tr key={row.id} className="align-top"><td className="px-4 py-4"><p className="text-sm font-medium">{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: data.workspace.timezone }).format(row.startsAt)}</p><p className="mt-1 text-xs text-muted">{row.reference}</p></td><td className="px-4 py-4"><p className="text-sm font-medium">{row.customerName}</p><p className="mt-1 text-xs text-muted">{row.customerEmail}</p></td><td className="px-4 py-4"><p className="text-sm">{row.serviceName}</p><p className="mt-1 text-xs text-muted">{row.staffName}</p></td><td className="px-4 py-4"><p className="text-sm font-medium">{money(row.depositAmountMinor, row.currency)}</p><p className="mt-1 text-xs text-muted">{row.depositStatus.toLowerCase()}</p></td><td className="px-4 py-4"><span className="inline-flex rounded-full bg-canvas px-2.5 py-1 text-xs font-semibold">{row.status.toLowerCase().replaceAll("_", " ")}</span>{["CONFIRMED", "NO_SHOW", "COMPLETED"].includes(row.status) && <div className="mt-3 flex flex-wrap gap-2">{row.status === "CONFIRMED" && <><form action={updateBookingAction}><input type="hidden" name="tenantSlug" value={tenantSlug}/><input type="hidden" name="bookingId" value={row.id}/><input type="hidden" name="action" value="complete"/><button className="focus-ring rounded-lg border border-line px-2 py-1.5 text-xs hover:bg-canvas">Complete</button></form><form action={updateBookingAction}><input type="hidden" name="tenantSlug" value={tenantSlug}/><input type="hidden" name="bookingId" value={row.id}/><input type="hidden" name="action" value="no-show"/><button className="focus-ring rounded-lg border border-line px-2 py-1.5 text-xs hover:bg-canvas">Mark no-show</button></form></>}{row.depositStatus === "PAID" && <form action={updateBookingAction}><input type="hidden" name="tenantSlug" value={tenantSlug}/><input type="hidden" name="bookingId" value={row.id}/><input type="hidden" name="action" value="refund"/><button className="focus-ring rounded-lg border border-line px-2 py-1.5 text-xs hover:bg-canvas">Refund deposit</button></form>}</div>}</td></tr>)}</tbody></table></div> : <div className="rounded-2xl border border-line bg-white p-10 text-center"><p className="font-medium">No bookings found</p><p className="mt-1 text-sm text-muted">Bookings will appear here after a customer reserves a time.</p></div>}</div>;
}
