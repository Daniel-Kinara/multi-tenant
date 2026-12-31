import type { Metadata } from "next";
import { Activity, Database, Fingerprint, ShieldCheck } from "lucide-react";

export const metadata: Metadata = { title: "Security" };

const controls = [
  { icon: Database, title: "Tenant scoped data", body: "Tenant data queries run in a transaction with a local organization context. PostgreSQL Row Level Security and tenant-matched foreign keys provide a database enforcement layer." },
  { icon: Fingerprint, title: "Session and access checks", body: "Sessions are validated on the server. Membership roles are checked near the data operation, and tenant IDs are never trusted from browser headers." },
  { icon: ShieldCheck, title: "Payment delegation", body: "Card details are collected by Stripe. Booking confirmation is driven by a signed webhook after payment verification, not by a browser redirect." },
  { icon: Activity, title: "Operational visibility", body: "Structured logs redact common personal fields and credentials. Health checks expose dependency status without returning database or Redis errors." },
];

export default function SecurityPage() {
  return (
    <main className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20 lg:px-12">
      <div className="max-w-3xl"><p className="text-sm font-semibold uppercase tracking-[.16em] text-brand">Security</p><h1 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">Security is built into the flow.</h1><p className="mt-5 text-lg leading-8 text-muted">The platform applies isolation and verification at more than one layer. Operational controls and provider configuration still matter, so this page describes the design rather than claiming a certification.</p></div>
      <div className="mt-12 grid gap-4 md:grid-cols-2">{controls.map(({ icon: Icon, title, body }) => <article key={title} className="rounded-3xl border border-line bg-white p-7"><span className="grid size-11 place-items-center rounded-xl bg-emerald-50 text-brand"><Icon size={20} /></span><h2 className="mt-5 text-lg font-semibold">{title}</h2><p className="mt-3 text-sm leading-6 text-muted">{body}</p></article>)}</div>
      <p className="mt-10 max-w-4xl rounded-2xl border border-line bg-white p-6 text-sm leading-6 text-muted">Production deployments must use a non-superuser PostgreSQL connection, TLS for database and payment traffic, real secrets from a secret manager, a verified sender domain, and reviewed retention and privacy policies. Card handling is delegated to Stripe; this does not make the rest of the service PCI compliant by itself.</p>
    </main>
  );
}
