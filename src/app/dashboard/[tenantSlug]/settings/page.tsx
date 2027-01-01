import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";

import { organization } from "@/db/schema";
import { updateWorkspaceAction } from "@/lib/dashboard-actions";
import { requireTenantMember } from "@/lib/tenancy";
import { KENYA_TIME_ZONE } from "@/lib/timezone";
import { withTenant } from "@/lib/tenant-db";

export default async function SettingsPage({ params, searchParams }: { params: Promise<{ tenantSlug: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  const { tenantSlug } = await params;
  const query = await searchParams;
  let access;
  try { access = await requireTenantMember(tenantSlug); } catch { notFound(); }
  const [workspace] = await withTenant(access.organizationId, (transaction) => transaction.select({ name: organization.name, slug: organization.slug,
    timezone: organization.defaultTimezone, cancellationPolicy: organization.cancellationPolicy, currency: organization.currency })
    .from(organization).where(eq(organization.id, access.organizationId)).limit(1));
  if (!workspace) notFound();
  const canEdit = ["OWNER", "ADMIN"].includes(access.member.role);
  return <div className="space-y-6"><div><p className="text-sm font-medium text-brand">Workspace configuration</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Settings</h1><p className="mt-2 text-sm text-muted">Workspace identity, Kenya time, and cancellation terms.</p></div>{query.saved && <p className="rounded-xl bg-brand-soft px-4 py-3 text-sm text-brand-strong">Workspace settings saved.</p>}{query.error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{query.error}</p>}<section className="rounded-3xl border border-line bg-white p-6"><form action={updateWorkspaceAction} className="max-w-2xl space-y-4"><input type="hidden" name="tenantSlug" value={tenantSlug}/><label className="block text-sm font-medium">Workspace name<input required name="name" defaultValue={workspace.name} disabled={!canEdit} className="focus-ring mt-2 w-full rounded-xl border border-line px-3 py-2.5 disabled:bg-canvas"/></label><label className="block text-sm font-medium">Workspace ID<div className="mt-2 flex items-center gap-2"><input required name="slug" defaultValue={workspace.slug} disabled={!canEdit} pattern="[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?" className="focus-ring min-w-0 flex-1 rounded-xl border border-line px-3 py-2.5 disabled:bg-canvas"/></div><span className="mt-1 block text-xs font-normal text-muted">Used in the workspace dashboard path.</span></label><label className="block text-sm font-medium">Default timezone<input required name="timezone" value={KENYA_TIME_ZONE} readOnly disabled={!canEdit} className="focus-ring mt-2 w-full rounded-xl border border-line bg-canvas px-3 py-2.5"/><span className="mt-1 block text-xs font-normal text-muted">Kenya uses Africa/Nairobi time in every county.</span></label><label className="block text-sm font-medium">Cancellation and deposit policy<textarea name="cancellationPolicy" maxLength={2000} rows={5} defaultValue={workspace.cancellationPolicy} disabled={!canEdit} className="focus-ring mt-2 w-full rounded-xl border border-line px-3 py-2.5 disabled:bg-canvas"/></label><p className="text-xs text-muted">Currency is currently {workspace.currency} and cannot be changed after bookings exist.</p>{canEdit && <button className="focus-ring rounded-xl bg-brand-strong px-4 py-2.5 text-sm font-semibold text-white">Save settings</button>}</form></section></div>;
}
