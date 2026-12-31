import { and, asc, eq } from "drizzle-orm";
import { ArrowRight, CalendarCheck2, MapPin, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { organization, service } from "@/db/schema";
import { resolveActiveTenant, withTenant } from "@/lib/tenant-db";
import { tenantSlugSchema } from "@/lib/validation/tenant";

export const dynamic = "force-dynamic";

export default async function TenantStorefrontPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const parsed = tenantSlugSchema.safeParse(tenantSlug);
  if (!parsed.success) notFound();
  const organizationId = await resolveActiveTenant(parsed.data);
  if (!organizationId) notFound();
  const content = await withTenant(organizationId, async (transaction) => {
    const [workspace] = await transaction.select({ name: organization.name, timezone: organization.defaultTimezone, cancellationPolicy: organization.cancellationPolicy })
      .from(organization).where(eq(organization.id, organizationId)).limit(1);
    const catalog = await transaction.select({ id: service.id, slug: service.slug, name: service.name, description: service.description,
      durationMinutes: service.durationMinutes, priceMinor: service.priceMinor, currency: service.currency,
      depositType: service.depositType, depositValue: service.depositValue })
      .from(service).where(and(eq(service.organizationId, organizationId), eq(service.active, true))).orderBy(asc(service.name));
    return workspace ? { workspace, catalog } : null;
  });
  if (!content) notFound();

  return <main className="min-h-screen bg-canvas"><header className="border-b border-line bg-white"><div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4"><Link href="/" className="text-lg font-semibold tracking-tight">{content.workspace.name}</Link><span className="inline-flex items-center gap-2 text-xs text-muted"><MapPin size={14} />{content.workspace.timezone}</span></div></header>
    <section className="mx-auto max-w-6xl px-5 pb-12 pt-14 sm:pt-20"><div className="max-w-2xl"><span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium text-brand-strong"><CalendarCheck2 size={14} />Appointments with care</span><h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">Book your next visit.</h1><p className="mt-4 max-w-xl text-base leading-7 text-muted">Choose a service and a time that works for you. Times are shown in your local timezone when you open the booking calendar.</p></div>
      <div className="mt-10 grid gap-4 md:grid-cols-2">{content.catalog.map((item) => {const deposit = item.depositType === "FIXED" ? item.depositValue : Math.round(item.priceMinor * item.depositValue / 10_000); return <article key={item.id} className="flex flex-col rounded-3xl border border-line bg-white p-6 shadow-sm"><div className="flex flex-1 items-start justify-between gap-4"><div><h2 className="text-xl font-semibold">{item.name}</h2><p className="mt-2 max-w-lg text-sm leading-6 text-muted">{item.description || "A one-to-one appointment with our team."}</p></div><span className="rounded-xl bg-canvas px-3 py-2 text-sm font-medium">{item.durationMinutes} min</span></div><div className="mt-7 flex flex-wrap items-end justify-between gap-4 border-t border-line pt-5"><div><p className="text-xl font-semibold">{new Intl.NumberFormat("en", { style: "currency", currency: item.currency }).format(item.priceMinor / 100)}</p><p className="mt-1 text-xs text-muted">Deposit due now: {new Intl.NumberFormat("en", { style: "currency", currency: item.currency }).format(deposit / 100)}</p></div><Link href={`/book/${item.slug}`} className="focus-ring inline-flex items-center gap-2 rounded-xl bg-brand-strong px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand">Choose a time <ArrowRight size={16} /></Link></div></article>; })}</div>
      {content.catalog.length === 0 && <div className="mt-10 rounded-3xl border border-dashed border-line bg-white p-10 text-center"><h2 className="font-semibold">Appointments are not available yet</h2><p className="mt-2 text-sm text-muted">Please check back soon.</p></div>}
      <div className="mt-8 flex items-start gap-3 rounded-2xl border border-line bg-white p-5 text-sm text-muted"><ShieldCheck size={18} className="mt-0.5 shrink-0 text-brand"/><p>{content.workspace.cancellationPolicy || "Cancellation and deposit terms are shown before checkout."}</p></div>
    </section></main>;
}
