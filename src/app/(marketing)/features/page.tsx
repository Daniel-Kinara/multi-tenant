import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarClock, CreditCard, Globe2, Layers3, LockKeyhole, UsersRound } from "lucide-react";

export const metadata: Metadata = { title: "Features" };

const capabilities = [
  { icon: CalendarClock, title: "Availability that respects local time", copy: "Build recurring hours and date exceptions in the provider’s IANA timezone. Slots are stored and compared as UTC instants, then shown in the client’s timezone." },
  { icon: CreditCard, title: "A deposit policy before payment", copy: "Set a fixed deposit or percentage per service. Clients see the amount and cancellation terms before confirming payment through Stripe." },
  { icon: LockKeyhole, title: "Tenant boundaries at the database", copy: "Tenant transactions set a local PostgreSQL tenant context. Row Level Security and composite foreign keys enforce the boundary beneath application filters." },
  { icon: UsersRound, title: "One calendar for the team", copy: "Assign services to staff, manage roles, and see external calendar busy windows alongside in-app appointments." },
  { icon: Globe2, title: "A workspace address clients remember", copy: "Give each provider a validated subdomain and keep the public service catalog at that address." },
  { icon: Layers3, title: "A record for each booking change", copy: "Booking state and payment events are persisted so webhook retries and reschedules can be handled idempotently." },
];

export default function FeaturesPage() {
  return (
    <main className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20 lg:px-12">
      <div className="max-w-3xl"><p className="text-sm font-semibold uppercase tracking-[.16em] text-brand">Features</p><h1 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">The booking details that make the day go smoothly.</h1><p className="mt-5 text-lg leading-8 text-muted">A practical set of tools for scheduling, payment, team coordination, and the policies around them.</p></div>
      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {capabilities.map(({ icon: Icon, title, copy }, index) => <article key={title} className="animate-enter rounded-3xl border border-line bg-white p-6 shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-lift" style={{ animationDelay: `${index * 60}ms` }}><span className="grid size-11 place-items-center rounded-xl bg-emerald-50 text-brand"><Icon size={20} /></span><h2 className="mt-5 text-lg font-semibold">{title}</h2><p className="mt-3 text-sm leading-6 text-muted">{copy}</p></article>)}
      </div>
      <div className="mt-12 flex flex-col justify-between gap-5 rounded-3xl bg-ink p-7 text-white sm:flex-row sm:items-center sm:p-9"><div><p className="text-sm text-emerald-200">Ready to get your schedule in order?</p><h2 className="mt-2 text-2xl font-semibold">Set up your workspace in a few steps.</h2></div><Link className="focus-ring inline-flex items-center justify-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-ink hover:bg-glow" href="/signup">Get started <ArrowRight size={16} /></Link></div>
    </main>
  );
}
