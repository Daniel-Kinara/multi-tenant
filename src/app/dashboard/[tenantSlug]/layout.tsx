import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { CalendarDays, LogOut, PanelsTopLeft, Plus, ArrowUpLeft } from "lucide-react";

import { DashboardBackLink } from "@/components/dashboard/dashboard-back-link";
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
      <header className="sticky top-0 z-30 border-b border-line/80 bg-white/95 shadow-sm backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1500px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link href={`/dashboard/${tenantSlug}`} className="focus-ring dashboard-interactive flex min-w-0 items-center gap-3 rounded-xl pr-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-strong text-white shadow-sm"><CalendarDays aria-hidden="true" size={18} /></span>
            <span className="min-w-0"><span className="block text-sm font-semibold leading-5">Slotwise</span><span className="block max-w-36 truncate text-xs text-muted sm:max-w-60">{tenantSlug}</span></span>
          </Link>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link href="/dashboard/workspaces" title="All workspaces" aria-label="All workspaces" className="focus-ring dashboard-interactive inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-2.5 text-sm font-medium text-muted hover:border-brand/30 hover:bg-canvas hover:text-ink sm:px-3">
              <PanelsTopLeft aria-hidden="true" size={16} /><span className="hidden md:inline">All workspaces</span>
            </Link>
            <Link href="/dashboard/workspaces/new" title="Create workspace" aria-label="Create workspace" className="focus-ring dashboard-interactive inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-brand-strong px-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand sm:px-3">
              <Plus aria-hidden="true" size={16} /><span className="hidden sm:inline">Create workspace</span>
            </Link>
            <span className="hidden max-w-48 truncate px-1 text-sm text-muted xl:inline">{member.session.user.name} · {member.member.role.toLowerCase()}</span>
            <form action={async () => { "use server"; await auth.api.signOut({ headers: await headers() }); redirect("/"); }}>
              <button type="submit" title="Sign out" aria-label="Sign out" className="focus-ring dashboard-interactive inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-2.5 text-sm text-muted hover:border-brand/30 hover:bg-canvas hover:text-ink sm:px-3">
                <LogOut aria-hidden="true" size={15} /><span className="hidden sm:inline">Sign out</span>
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1500px] gap-5 px-4 pb-8 sm:px-6 lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-8 lg:px-8 lg:py-7">
        <aside className="dashboard-nav-scroll sticky top-16 z-20 -mx-4 border-b border-line/80 bg-white/95 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-20 lg:mx-0 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:rounded-2xl lg:border lg:bg-white lg:p-3 lg:shadow-sm lg:backdrop-blur-none">
          <div className="mb-3 hidden items-center gap-2 px-3 pt-2 text-[11px] font-bold uppercase tracking-[.14em] text-muted lg:flex"><span className="size-2 rounded-full bg-brand" /> Workspace</div>
          <DashboardNav slug={tenantSlug} className="dashboard-nav-scroll flex gap-1 overflow-x-auto pb-1 lg:grid lg:overflow-visible lg:pb-0" />
          <Link href="/" className="focus-ring dashboard-interactive mt-3 hidden min-h-10 items-center gap-2 rounded-xl px-3 text-xs font-medium text-muted hover:bg-canvas hover:text-ink lg:inline-flex"><ArrowUpLeft aria-hidden="true" size={15} />Back to website</Link>
        </aside>
        <main className="min-w-0 pt-5 lg:pt-1">
          <DashboardBackLink slug={tenantSlug} />
          {children}
        </main>
      </div>
    </div>
  );
}
