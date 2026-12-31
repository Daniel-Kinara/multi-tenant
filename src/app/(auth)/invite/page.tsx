import { acceptInvitationAction } from "@/lib/dashboard-actions";

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string; tenant?: string; error?: string }> }) {
  const query = await searchParams;
  const token = query.token ?? "";
  const tenant = query.tenant ?? "";
  return <main className="mx-auto max-w-lg px-5 py-16"><div className="rounded-3xl border border-line bg-white p-7"><p className="text-sm font-medium text-brand">Workspace invitation</p><h1 className="mt-2 text-2xl font-semibold tracking-tight">Join {tenant || "your team"}</h1><p className="mt-2 text-sm leading-6 text-muted">Sign in with the email address the invite was sent to, then accept the invitation.</p>{query.error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">This invitation is expired, invalid, or belongs to a different email address.</p>}<form action={acceptInvitationAction} className="mt-6"><input type="hidden" name="token" value={token}/><input type="hidden" name="tenantSlug" value={tenant}/><button className="focus-ring w-full rounded-xl bg-brand-strong px-4 py-3 text-sm font-semibold text-white">Accept invitation</button></form></div></main>;
}
