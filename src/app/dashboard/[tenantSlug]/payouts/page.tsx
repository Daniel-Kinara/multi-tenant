import { and, desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";

import { booking, organization, paymentEvent } from "@/db/schema";
import { createConnectOnboardingAction } from "@/lib/dashboard-actions";
import { getEnv } from "@/lib/env";
import { requireTenantMember } from "@/lib/tenancy";
import { withTenant } from "@/lib/tenant-db";

export default async function PayoutsPage({ params, searchParams }: { params: Promise<{ tenantSlug: string }>; searchParams: Promise<{ connected?: string; refresh?: string }> }) {
  const { tenantSlug } = await params;
  const query = await searchParams;
  let access;
  try { access = await requireTenantMember(tenantSlug); } catch { notFound(); }
  const data = await withTenant(access.organizationId, async (transaction) => {
    const [workspace] = await transaction.select({ name: organization.name, stripeAccountId: organization.stripeAccountId,
      chargesEnabled: organization.stripeChargesEnabled, payoutsEnabled: organization.stripePayoutsEnabled }).from(organization).where(eq(organization.id, access.organizationId)).limit(1);
    const ledger = await transaction.select({ id: paymentEvent.id, type: paymentEvent.eventType, amountMinor: paymentEvent.amountMinor,
      currency: paymentEvent.currency, createdAt: paymentEvent.createdAt, reference: booking.reference })
      .from(paymentEvent).innerJoin(booking, and(eq(paymentEvent.bookingId, booking.id), eq(paymentEvent.organizationId, booking.organizationId)))
      .where(eq(paymentEvent.organizationId, access.organizationId)).orderBy(desc(paymentEvent.createdAt)).limit(100);
    return { workspace, ledger };
  });
  if (!data.workspace) notFound();
  const configured = Boolean(getEnv().STRIPE_SECRET_KEY);
  return <div className="space-y-6"><div><p className="text-sm font-medium text-brand">Deposits and transfers</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Payouts</h1><p className="mt-2 text-sm text-muted">Connect a Stripe Express account to accept deposits and receive payouts.</p></div>{query.connected && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-brand-strong">Stripe returned to your workspace. Account status updates arrive through the Connect webhook.</p>}
    <section className="rounded-3xl border border-line bg-white p-6"><div className="flex flex-wrap items-start justify-between gap-5"><div><h2 className="font-semibold">Stripe Connect status</h2><p className="mt-1 text-sm text-muted">{data.workspace.stripeAccountId ? `Account ${data.workspace.stripeAccountId}` : "No payout account connected"}</p><div className="mt-4 flex flex-wrap gap-2"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${data.workspace.chargesEnabled ? "bg-emerald-50 text-brand-strong" : "bg-canvas text-muted"}`}>Charges {data.workspace.chargesEnabled ? "enabled" : "not enabled"}</span><span className={`rounded-full px-3 py-1 text-xs font-semibold ${data.workspace.payoutsEnabled ? "bg-emerald-50 text-brand-strong" : "bg-canvas text-muted"}`}>Payouts {data.workspace.payoutsEnabled ? "enabled" : "not enabled"}</span></div></div>{access.member.role === "OWNER" && configured && <form action={createConnectOnboardingAction} className="flex flex-wrap items-center gap-2"><input type="hidden" name="tenantSlug" value={tenantSlug}/>{!data.workspace.stripeAccountId && <label className="text-xs text-muted">Business country<input name="country" required maxLength={2} placeholder="KE" className="focus-ring ml-2 w-16 rounded-lg border border-line px-2 py-2 uppercase"/></label>}<button className="focus-ring rounded-xl bg-brand-strong px-4 py-2.5 text-sm font-semibold text-white">{data.workspace.stripeAccountId ? "Continue account setup" : "Connect Stripe"}</button></form>}</div>{!configured && <p className="mt-5 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">Stripe is not configured for this environment yet.</p>}</section>
    <section className="overflow-hidden rounded-3xl border border-line bg-white"><div className="border-b border-line px-5 py-4"><h2 className="font-semibold">Deposit ledger</h2><p className="mt-1 text-xs text-muted">Verified Stripe payment and refund events for this workspace.</p></div>{data.ledger.length ? <div className="divide-y divide-line">{data.ledger.map((entry) => <div key={entry.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><div><p className="text-sm font-medium">{entry.reference} · {entry.type.replaceAll(".", " ")}</p><p className="mt-1 text-xs text-muted">{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(entry.createdAt)}</p></div><p className={`text-sm font-semibold ${entry.type.startsWith("refund") ? "text-red-700" : ""}`}>{entry.type.startsWith("refund") ? "−" : "+"}{new Intl.NumberFormat("en", { style: "currency", currency: entry.currency }).format(entry.amountMinor / 100)}</p></div>)}</div> : <p className="px-5 py-10 text-center text-sm text-muted">No deposit events have been recorded.</p>}</section></div>;
}
