import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowUpRight, Plus } from "lucide-react";

import { currentSession } from "@/lib/tenancy";
import { listUserWorkspaces } from "@/lib/tenant-db";

export const metadata: Metadata = { title: "Your workspaces" };

export default async function WorkspacesPage() {
  const session = await currentSession();
  if (!session) redirect("/login");
  const workspaces = await listUserWorkspaces(session.user.id);
  if (workspaces.length === 0) redirect("/dashboard");

  return (
    <main className="dashboard-page-enter mx-auto max-w-4xl px-5 py-14 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-brand">Your account</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Your workspaces</h1>
          <p className="mt-2 text-sm text-muted">Choose a workspace or create another one.</p>
        </div>
        <Link href="/dashboard/workspaces/new" className="focus-ring dashboard-interactive inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-strong px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand">
          <Plus size={17} /> Create workspace
        </Link>
      </div>
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        {workspaces.map((workspace) => (
          <Link key={workspace.organizationId} href={`/dashboard/${workspace.slug}`} className="focus-ring dashboard-interactive flex items-center justify-between rounded-2xl border border-line bg-white p-5 shadow-sm hover:-translate-y-0.5 hover:border-brand/30 hover:shadow-lift">
            <div><p className="font-semibold">{workspace.slug}</p><p className="mt-1 text-sm text-muted">{workspace.role.toLowerCase()}</p></div>
            <ArrowUpRight className="text-brand" size={19} />
          </Link>
        ))}
      </div>
    </main>
  );
}
