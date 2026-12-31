import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import Link from "next/link";

import { organization, service } from "@/db/schema";
import { BookingForm } from "@/components/booking/booking-form";
import { resolveActiveTenant, withTenant } from "@/lib/tenant-db";
import { tenantSlugSchema } from "@/lib/validation/tenant";

export const dynamic = "force-dynamic";

export default async function ServiceBookingPage({ params }: { params: Promise<{ tenantSlug: string; serviceSlug: string }> }) {
  const { tenantSlug, serviceSlug } = await params;
  const slug = tenantSlugSchema.safeParse(tenantSlug);
  if (!slug.success) notFound();
  const organizationId = await resolveActiveTenant(slug.data);
  if (!organizationId) notFound();
  const details = await withTenant(organizationId, async (transaction) => {
    const [workspace] = await transaction.select({ name: organization.name, timezone: organization.defaultTimezone })
      .from(organization).where(eq(organization.id, organizationId)).limit(1);
    const [selected] = await transaction.select({ slug: service.slug, name: service.name, description: service.description,
      durationMinutes: service.durationMinutes, priceMinor: service.priceMinor, currency: service.currency,
      depositType: service.depositType, depositValue: service.depositValue })
      .from(service).where(and(eq(service.organizationId, organizationId), eq(service.slug, serviceSlug), eq(service.active, true))).limit(1);
    return workspace && selected ? { workspace, service: selected } : null;
  });
  if (!details) notFound();
  const depositMinor = details.service.depositType === "FIXED" ? details.service.depositValue : Math.round(details.service.priceMinor * details.service.depositValue / 10_000);
  return <main className="min-h-screen bg-canvas px-4 py-8 sm:px-6"><div className="mx-auto max-w-3xl"><Link href="/" className="text-sm font-medium text-brand-strong">← {details.workspace.name}</Link><div className="mt-8"><p className="text-sm font-medium text-brand">Book an appointment</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">{details.service.name}</h1><p className="mt-2 text-sm text-muted">{details.service.durationMinutes} minutes · {new Intl.NumberFormat("en", { style: "currency", currency: details.service.currency }).format(details.service.priceMinor / 100)} total · {new Intl.NumberFormat("en", { style: "currency", currency: details.service.currency }).format(depositMinor / 100)} deposit</p></div><div className="mt-7"><BookingForm tenantSlug={tenantSlug} serviceSlug={serviceSlug} /></div></div></main>;
}
