import type { Metadata } from "next";
import Link from "next/link";
import { Check, ArrowRight } from "lucide-react";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Pricing" };

function formatMonthly(minor: number | undefined): string { return minor === undefined ? "Configure before launch" : `${new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES" }).format(minor / 100)} / month`; }

export default function PricingPage() {
  const env = getEnv();
  const plans = [
    { name: "Solo provider", price: formatMonthly(env.SOLO_PRICE_MONTHLY_MINOR), description: "For one provider building a steady rhythm.", features: ["One provider calendar", "Online booking page", "Deposit rules and reminders", "Booking and payment history"] },
    { name: "Studio / clinic team", price: formatMonthly(env.TEAM_PRICE_MONTHLY_MINOR), description: "For a studio or clinic coordinating multiple people.", features: ["Team calendars and roles", "Service assignments", "Calendar sync", "Booking and deposit ledger"], featured: true },
    { name: "Enterprise", price: "Contact for pricing", description: "For larger teams with rollout and support needs.", features: ["Custom staff limits", "Migration planning", "Priority support", "Security and data review"] },
  ];
  return (
    <main className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20 lg:px-12">
      <div className="mx-auto max-w-3xl text-center"><p className="text-sm font-semibold uppercase tracking-[.16em] text-brand">Pricing</p><h1 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">A plan for the way your team works.</h1><p className="mt-5 text-lg leading-8 text-muted">Start small, add staff when you need them, and keep payment costs clear before you connect Stripe.</p></div>
      <div className="mt-12 grid gap-5 lg:grid-cols-3">
        {plans.map((plan) => <article key={plan.name} className={`rounded-3xl border p-7 ${plan.featured ? "border-brand bg-brand-strong text-white shadow-lift" : "border-line bg-white"}`}>
          {plan.featured && <p className="mb-4 inline-flex rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-emerald-100">Most popular</p>}
          <h2 className="text-xl font-semibold">{plan.name}</h2><p className={`mt-2 min-h-12 text-sm ${plan.featured ? "text-white/65" : "text-muted"}`}>{plan.description}</p>
          <p className="mt-6 text-2xl font-semibold tracking-tight">{plan.price}</p>
          <ul className="mt-7 space-y-3">{plan.features.map((feature) => <li key={feature} className="flex gap-3 text-sm"><Check className={plan.featured ? "text-glow" : "text-brand"} size={17} /><span>{feature}</span></li>)}</ul>
          {plan.name === "Enterprise" ? env.SUPPORT_EMAIL ? <a className="focus-ring mt-8 flex items-center justify-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-brand-strong" href={`mailto:${env.SUPPORT_EMAIL}?subject=Enterprise%20pricing`}>Contact sales <ArrowRight size={16} /></a> : <p className="mt-8 rounded-full border border-line px-5 py-3 text-center text-sm text-muted">Configure a support email to enable sales contact.</p> : <Link className={`focus-ring mt-8 flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition hover:-translate-y-0.5 ${plan.featured ? "bg-white text-ink hover:bg-glow" : "bg-ink text-white hover:bg-brand-strong"}`} href="/signup">Start setup <ArrowRight size={16} /></Link>}
        </article>)}
      </div>
      <div className="mx-auto mt-8 max-w-4xl rounded-2xl border border-line bg-white p-5 text-sm leading-6 text-muted sm:p-6"><strong className="text-ink">Fees:</strong> Stripe processing fees vary by country and payment method. The platform fee is {env.STRIPE_PLATFORM_FEE_BPS === undefined ? "not configured yet" : `${(env.STRIPE_PLATFORM_FEE_BPS / 100).toFixed(2)}% of the deposit`}. Monthly plan pricing and the platform fee must be reviewed before launch.</div>
    </main>
  );
}
