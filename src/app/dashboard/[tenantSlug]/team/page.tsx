import { and, desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";

import { invitation, organizationMember, user } from "@/db/schema";
import { createInvitationAction } from "@/lib/dashboard-actions";
import { requireTenantMember } from "@/lib/tenancy";
import { withTenant } from "@/lib/tenant-db";

export default async function TeamPage({ params, searchParams }: { params: Promise<{ tenantSlug: string }>; searchParams: Promise<{ invited?: string; error?: string }> }) {
  const { tenantSlug } = await params;
  const query = await searchParams;
  let access;
  try { access = await requireTenantMember(tenantSlug); } catch { notFound(); }
  const data = await withTenant(access.organizationId, async (transaction) => {
    const members = await transaction.select({ id: organizationMember.id, name: user.name, email: user.email, role: organizationMember.role, createdAt: organizationMember.createdAt })
      .from(organizationMember).innerJoin(user, eq(organizationMember.userId, user.id)).where(eq(organizationMember.organizationId, access.organizationId)).orderBy(desc(organizationMember.createdAt));
    const invites = await transaction.select({ id: invitation.id, email: invitation.email, role: invitation.role, status: invitation.status, expiresAt: invitation.expiresAt })
      .from(invitation).where(and(eq(invitation.organizationId, access.organizationId), eq(invitation.status, "PENDING"))).orderBy(desc(invitation.createdAt));
    return { members, invites };
  });
  const canManage = ["OWNER", "ADMIN"].includes(access.member.role);
  return <div className="space-y-6"><div><p className="text-sm font-medium text-brand">Workspace access</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Team</h1><p className="mt-2 text-sm text-muted">Invite providers and assign workspace roles.</p></div>{query.invited && <p className="rounded-xl bg-brand-soft px-4 py-3 text-sm text-brand-strong">Invitation sent.</p>}{query.error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{query.error}</p>}
    <section className="overflow-hidden rounded-3xl border border-line bg-white"><div className="border-b border-line px-5 py-4"><h2 className="font-semibold">Members</h2></div><div className="divide-y divide-line">{data.members.map((member) => <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><div><p className="text-sm font-semibold">{member.name}</p><p className="mt-1 text-xs text-muted">{member.email}</p></div><span className="rounded-full bg-canvas px-3 py-1 text-xs font-semibold">{member.role.toLowerCase()}</span></div>)}</div></section>
    {canManage && <div className="grid gap-4 lg:grid-cols-2"><section className="rounded-3xl border border-line bg-white p-5"><h2 className="font-semibold">Invite a teammate</h2><p className="mt-1 text-sm text-muted">Invitations expire after seven days and only work for the invited email address.</p><form action={createInvitationAction} className="mt-4 space-y-3"><input type="hidden" name="tenantSlug" value={tenantSlug}/><label className="block text-sm font-medium">Email<input required type="email" name="email" className="focus-ring mt-2 w-full rounded-xl border border-line px-3 py-2.5"/></label><label className="block text-sm font-medium">Role<select name="role" className="focus-ring mt-2 w-full rounded-xl border border-line bg-white px-3 py-2.5"><option value="STAFF">Staff</option><option value="RECEPTIONIST">Receptionist</option><option value="ADMIN">Admin</option></select></label><button className="focus-ring rounded-xl bg-brand-strong px-4 py-2.5 text-sm font-semibold text-white">Send invite</button></form></section><section className="rounded-3xl border border-line bg-white p-5"><h2 className="font-semibold">Pending invitations</h2>{data.invites.length ? <div className="mt-3 divide-y divide-line">{data.invites.map((invite) => <div key={invite.id} className="py-3"><p className="text-sm font-medium">{invite.email}</p><p className="mt-1 text-xs text-muted">{invite.role.toLowerCase()} · expires {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(invite.expiresAt)}</p></div>)}</div> : <p className="mt-3 text-sm text-muted">No pending invites.</p>}</section></div>}</div>;
}
