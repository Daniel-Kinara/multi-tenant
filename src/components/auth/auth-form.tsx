"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { authClient } from "@/lib/auth-client";

type AuthFormProps = { mode: "login" | "signup"; initialWorkspaceSlug?: string; socialProviders?: { google: boolean; microsoft: boolean } };

export function AuthForm({ mode, initialWorkspaceSlug, socialProviders = { google: false, microsoft: false } }: AuthFormProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const isSignup = mode === "signup";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    try {
      const result = isSignup
        ? await authClient.signUp.email({ name: String(form.get("name") ?? "").trim(), email, password,
            callbackURL: initialWorkspaceSlug ? `/onboarding?slug=${encodeURIComponent(initialWorkspaceSlug)}` : "/onboarding" })
        : await authClient.signIn.email({ email, password, callbackURL: "/dashboard" });
      if (result.error) { setMessage("We couldn’t complete that request. Check your details or use the verification email."); return; }
      if (isSignup) { setMessage("Check your inbox for a verification link, then sign in to continue."); return; }
      router.push("/dashboard");
      router.refresh();
    } catch { setMessage("The authentication service is temporarily unavailable. Try again shortly."); }
    finally { setBusy(false); }
  }

  async function signInSocial(provider: "google" | "microsoft") {
    setBusy(true); setMessage(null);
    try {
      const result = await authClient.signIn.social({ provider, callbackURL: isSignup ? "/onboarding" : "/dashboard" });
      if (result.error) setMessage("We couldn’t start that sign-in. Try email and password instead.");
    } catch { setMessage("The authentication service is temporarily unavailable. Try again shortly."); }
    finally { setBusy(false); }
  }

  return (
    <form className="mt-7 space-y-4" onSubmit={submit}>
      {isSignup && <div><label htmlFor="name" className="mb-1.5 block text-sm font-medium">Your name</label><input id="name" name="name" autoComplete="name" required minLength={2} maxLength={120} className="focus-ring w-full rounded-xl border border-line bg-white px-4 py-3 text-sm" /></div>}
      <div><label htmlFor="email" className="mb-1.5 block text-sm font-medium">Email</label><input id="email" name="email" type="email" autoComplete="email" required maxLength={254} className="focus-ring w-full rounded-xl border border-line bg-white px-4 py-3 text-sm" /></div>
      <div><label htmlFor="password" className="mb-1.5 block text-sm font-medium">Password</label><input id="password" name="password" type="password" autoComplete={isSignup ? "new-password" : "current-password"} required minLength={12} maxLength={128} className="focus-ring w-full rounded-xl border border-line bg-white px-4 py-3 text-sm" />{isSignup && <p className="mt-1.5 text-xs text-muted">Use at least 12 characters.</p>}</div>
      {message && <p role="status" aria-live="polite" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-brand-strong">{message}</p>}
      <button type="submit" disabled={busy} className="focus-ring flex w-full items-center justify-center rounded-xl bg-brand-strong px-4 py-3 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-brand disabled:cursor-wait disabled:opacity-60">{busy ? "Working…" : isSignup ? "Create account" : "Sign in"}</button>
      {(socialProviders.google || socialProviders.microsoft) && <div className="space-y-2 border-t border-line pt-4">{socialProviders.google && <button type="button" disabled={busy} onClick={() => void signInSocial("google")} className="focus-ring w-full rounded-xl border border-line px-4 py-3 text-sm font-semibold hover:bg-canvas disabled:opacity-50">Continue with Google</button>}{socialProviders.microsoft && <button type="button" disabled={busy} onClick={() => void signInSocial("microsoft")} className="focus-ring w-full rounded-xl border border-line px-4 py-3 text-sm font-semibold hover:bg-canvas disabled:opacity-50">Continue with Microsoft</button>}</div>}
      <p className="pt-2 text-center text-sm text-muted">{isSignup ? "Already have an account?" : "New to Slotwise?"} <Link className="font-semibold text-brand-strong hover:underline" href={isSignup ? "/login" : "/signup"}>{isSignup ? "Sign in" : "Create an account"}</Link></p>
    </form>
  );
}
