import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { CalendarDays, LogOut, Plus } from "lucide-react";

import { DashboardNav } from "@/components/dashboard/dashboard-nav";
import { auth } from "@/lib/auth";
import { TenantAccessError, requireTenantMember } from "@/lib/tenancy";

export default async function TenantDashboardLayout({ children, params }: { children: ReactNode; params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  let member: Awaited<ReturnType<typeof requireTenantMember>>;
  try {
    member = await requireTenantMember(tenantSlug);
  } catch (error) {
    if (error instanceof TenantAccessError && error.status === 401) redirect(`/login?callbackURL=${encodeURIComponent(`/dashboard/${tenantSlug}`)}`);
    if (error instanceof TenantAccessError && error.status === 404) notFound();
    redirect("/dashboard");
  }

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1500px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-brand text-white"><CalendarDays size={18} /></span><div><p className="text-sm font-semibold">Slotwise</p><p className="text-xs text-muted">{tenantSlug}</p></div></div>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link href="/dashboard/workspaces" className="focus-ring inline-flex min-h-10 items-center rounded-xl border border-line px-3 py-2 text-sm text-muted hover:bg-canvas">All workspaces</Link>
            <Link href="/dashboard/workspaces/new" aria-label="Create workspace" className="focus-ring inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand-strong px-3 py-2 text-sm font-semibold text-white hover:bg-brand"><Plus size={16} /><span className="hidden sm:inline">Create workspace</span></Link>
            <span className="hidden text-sm text-muted xl:inline">{member.session.user.name} · {member.member.role.toLowerCase()}</span>
            <form action={async () => { "use server"; await auth.api.signOut({ headers: await headers() }); redirect("/"); }}><button aria-label="Sign out" className="focus-ring inline-flex min-h-10 items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm text-muted hover:bg-canvas"><LogOut size={15} /><span className="hidden sm:inline">Sign out</span></button></form>
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1500px] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:px-8">
        <aside className="lg:sticky lg:top-24 lg:h-[calc(100vh-7rem)]"><div className="mb-3 flex items-center gap-2 px-3 text-xs font-semibold uppercase tracking-wider text-muted"><span className="size-2 rounded-full bg-brand" /> Workspace</div><DashboardNav slug={tenantSlug} className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1" /><Link href="/" className="focus-ring mt-5 block rounded-xl px-3 py-2 text-xs text-muted hover:text-ink">Back to website</Link></aside>
        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
