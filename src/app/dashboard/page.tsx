import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowUpRight } from "lucide-react";

import { currentSession } from "@/lib/tenancy";
import { listUserWorkspaces } from "@/lib/tenant-db";

export default async function DashboardIndexPage() {
  const session = await currentSession();
  if (!session) redirect("/login");
  const workspaces = await listUserWorkspaces(session.user.id);
  if (workspaces.length === 0) redirect("/onboarding");
  if (workspaces.length === 1) redirect(`/dashboard/${workspaces[0].slug}`);

  return <main className="mx-auto max-w-4xl px-5 py-14 sm:px-8"><p className="text-sm font-semibold text-brand">Your workspaces</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Choose where to work</h1><div className="mt-8 grid gap-3">{workspaces.map((workspace) => <Link key={workspace.organizationId} href={`/dashboard/${workspace.slug}`} className="focus-ring flex items-center justify-between rounded-2xl border border-line bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-lift"><div><p className="font-semibold">{workspace.slug}</p><p className="mt-1 text-sm text-muted">{workspace.role.toLowerCase()}</p></div><ArrowUpRight className="text-brand" size={19} /></Link>)}</div></main>;
}
