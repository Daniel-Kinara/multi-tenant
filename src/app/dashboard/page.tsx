import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";

import { currentSession } from "@/lib/tenancy";
import { listUserWorkspaces } from "@/lib/tenant-db";

export default async function DashboardIndexPage({ searchParams }: { searchParams: Promise<{ slug?: string }> }) {
  const params = await searchParams;
  const session = await currentSession();
  if (!session) redirect("/login");
  const workspaces = await listUserWorkspaces(session.user.id);
  if (workspaces.length === 1) redirect(`/dashboard/${workspaces[0].slug}`);
  if (workspaces.length > 1) redirect("/dashboard/workspaces");

  const createHref = params.slug
    ? `/dashboard/workspaces/new?slug=${encodeURIComponent(params.slug)}`
    : "/dashboard/workspaces/new";

  return (
    <main className="dashboard-page-enter mx-auto max-w-4xl px-5 py-14 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-brand">Your account</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Welcome, {session.user.name.split(" ")[0]}.</h1>
          <p className="mt-2 text-sm text-muted">
            Create a workspace to set up your services, team, and bookings.
          </p>
        </div>
        <Link href={createHref} className="focus-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-strong px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand">
          <Plus size={17} /> Create workspace
        </Link>
      </div>
      <section className="mt-8 rounded-2xl border border-line bg-white p-6 sm:p-8">
        <h2 className="font-semibold">Start with your first workspace</h2>
        <p className="mt-2 max-w-xl text-sm leading-6 text-muted">A workspace is your private area for managing appointments. You can create more workspaces later and switch between them from your dashboard.</p>
        <Link href={createHref} className="focus-ring mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold hover:bg-canvas">
          <Plus size={17} /> Set up a workspace
        </Link>
      </section>
    </main>
  );
}
