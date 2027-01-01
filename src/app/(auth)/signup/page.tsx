import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ slug?: string }> }) {
  const params = await searchParams;
  const env = getEnv();
  return <><p className="text-sm font-semibold text-brand">Get started</p><h2 className="mt-2 text-2xl font-semibold tracking-tight">Create your account</h2><p className="mt-2 text-sm leading-6 text-muted">Create your account, then manage your workspaces from one dashboard.</p><AuthForm mode="signup" initialWorkspaceSlug={params.slug} socialProviders={{ google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), microsoft: Boolean(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET) }} /></>;
}
