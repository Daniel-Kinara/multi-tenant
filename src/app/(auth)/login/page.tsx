import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  const env = getEnv();
  return <><p className="text-sm font-semibold text-brand">Welcome back</p><h2 className="mt-2 text-2xl font-semibold tracking-tight">Sign in to Slotwise</h2><p className="mt-2 text-sm leading-6 text-muted">Your schedule is waiting.</p><AuthForm mode="login" socialProviders={{ google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), microsoft: Boolean(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET) }} /></>;
}
