import { BookingPortal } from "@/components/booking/booking-portal";

export default async function BookingPortalPage({ params }: { params: Promise<{ tenantSlug: string; reference: string }> }) {
  const { tenantSlug, reference } = await params;
  return <main className="min-h-screen bg-canvas px-4 py-10 sm:px-6"><div className="mx-auto max-w-2xl"><p className="text-sm font-medium text-brand">Booking portal</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Your appointment</h1><p className="mt-2 text-sm text-muted">Reference {reference}</p><div className="mt-7"><BookingPortal tenantSlug={tenantSlug} reference={reference} /></div></div></main>;
}
