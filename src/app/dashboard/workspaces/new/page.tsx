import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { WorkspaceSetupForm } from "@/components/auth/workspace-setup-form";
import { currentSession } from "@/lib/tenancy";

export const metadata: Metadata = { title: "Create a workspace" };

export default async function CreateWorkspacePage({ searchParams }: { searchParams: Promise<{ slug?: string }> }) {
  const session = await currentSession();
  if (!session) redirect("/login?callbackURL=%2Fdashboard%2Fworkspaces%2Fnew");
  const params = await searchParams;

  return (
    <main className="dashboard-page-enter min-h-screen bg-canvas px-5 py-8 sm:px-8 sm:py-12">
      <div className="mx-auto w-full max-w-2xl">
        <Link href="/dashboard" className="focus-ring inline-flex min-h-10 items-center rounded-lg px-2 text-sm font-medium text-muted hover:text-ink">← Back to dashboard</Link>
        <section className="mt-4 rounded-3xl border border-line bg-white p-6 shadow-lift sm:p-9">
          <p className="text-sm font-semibold text-brand">Workspace setup</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Create your booking workspace</h1>
          <p className="mt-2 text-sm leading-6 text-muted">Set up a workspace for your business. You can switch between workspaces from your dashboard.</p>
          <WorkspaceSetupForm initialSlug={params.slug} />
        </section>
      </div>
    </main>
  );
}
