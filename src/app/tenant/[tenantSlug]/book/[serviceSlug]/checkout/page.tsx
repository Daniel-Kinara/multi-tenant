import Link from "next/link";

import { StripeCheckout } from "@/components/booking/stripe-checkout";
import { getEnv } from "@/lib/env";

export default async function DepositCheckoutPage({ params, searchParams }: { params: Promise<{ tenantSlug: string; serviceSlug: string }>; searchParams: Promise<{ reference?: string }> }) {
  const { serviceSlug } = await params;
  const { reference = "" } = await searchParams;
  const env = getEnv();
  return <main className="min-h-screen bg-canvas px-4 py-10 sm:px-6"><div className="mx-auto max-w-xl"><Link href={`/book/${encodeURIComponent(serviceSlug)}`} className="text-sm font-medium text-brand-strong">← Back to booking</Link><p className="mt-8 text-sm font-medium text-brand">Secure deposit checkout</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Complete your deposit</h1><p className="mt-2 text-sm text-muted">Your selected time is held for 10 minutes. Booking confirmation comes from the verified payment result.</p><div className="mt-6"><StripeCheckout reference={reference} publishableKey={env.STRIPE_PUBLISHABLE_KEY ?? ""} /></div></div></main>;
}
