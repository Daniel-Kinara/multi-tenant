import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { WorkspaceSetupForm } from "@/components/auth/workspace-setup-form";
import { currentSession } from "@/lib/tenancy";
import { getRoutingEnv } from "@/lib/routing-env";

export const metadata: Metadata = { title: "Set up your workspace" };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ slug?: string }> }) {
  const params = await searchParams;
  const session = await currentSession();
  if (!session) redirect("/login");

  return <><p className="text-sm font-semibold text-brand">Workspace setup</p><h1 className="mt-2 text-2xl font-semibold tracking-tight">Create your booking space</h1><p className="mt-2 text-sm leading-6 text-muted">Set the timezone your availability uses. Clients can still view times in their own timezone.</p><WorkspaceSetupForm appDomain={getRoutingEnv().APP_DOMAIN} initialSlug={params.slug} /></>;
}
