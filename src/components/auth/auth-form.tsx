"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { authClient } from "@/lib/auth-client";
import { signInInputSchema, signUpInputSchema } from "@/lib/validation/auth";

type AuthFormProps = { mode: "login" | "signup"; initialWorkspaceSlug?: string; socialProviders?: { google: boolean; microsoft: boolean } };
type Notice = { kind: "error" | "success"; text: string };

export function AuthForm({ mode, initialWorkspaceSlug, socialProviders = { google: false, microsoft: false } }: AuthFormProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const isSignup = mode === "signup";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
      ...(isSignup ? { name: String(form.get("name") ?? "") } : {}),
    };
    const parsed = isSignup ? signUpInputSchema.safeParse(input) : signInInputSchema.safeParse(input);
    if (!parsed.success) {
      setNotice({
        kind: "error",
        text: isSignup
          ? "Enter a name, a valid email address, and a password with at least 12 characters."
          : "Enter a valid email address and your password.",
      });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      let result;
      if (isSignup && "name" in parsed.data && typeof parsed.data.name === "string") {
        result = await authClient.signUp.email({
          name: parsed.data.name,
          email: parsed.data.email,
          password: parsed.data.password,
          callbackURL: initialWorkspaceSlug ? `/onboarding?slug=${encodeURIComponent(initialWorkspaceSlug)}` : "/onboarding",
        });
      } else if (!isSignup) {
        result = await authClient.signIn.email({
          email: parsed.data.email,
          password: parsed.data.password,
          callbackURL: "/dashboard",
        });
      } else {
        setNotice({ kind: "error", text: "We couldn’t validate your account details. Please try again." });
        return;
      }
      if (result.error) {
        setNotice({
          kind: "error",
          text: result.error.status === 429
            ? "Too many attempts. Wait a minute, then try again."
            : isSignup
              ? "We couldn’t create your account right now. Please try again shortly. Contact support if the problem continues."
              : "We couldn’t sign you in. Check your email and password, then try again.",
        });
        return;
      }
      if (isSignup) {
        router.push(initialWorkspaceSlug ? `/onboarding?slug=${encodeURIComponent(initialWorkspaceSlug)}` : "/onboarding");
        return;
      }
      router.push("/dashboard");
    } catch {
      setNotice({ kind: "error", text: "The authentication service is temporarily unavailable. Try again shortly." });
    }
    finally { setBusy(false); }
  }

  async function signInSocial(provider: "google" | "microsoft") {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await authClient.signIn.social({ provider, callbackURL: isSignup ? "/onboarding" : "/dashboard" });
      if (result.error) {
        setNotice({
          kind: "error",
          text: result.error.status === 429
            ? "Too many attempts. Wait a minute, then try again."
            : "We couldn’t start that sign-in. Try email and password instead.",
        });
      }
    } catch { setNotice({ kind: "error", text: "The authentication service is temporarily unavailable. Try again shortly." }); }
    finally { setBusy(false); }
  }

  return (
    <form className="mt-7 space-y-4" onSubmit={submit} aria-busy={busy}>
      <fieldset disabled={busy} className="space-y-4 border-0 p-0">
      {isSignup && <div><label htmlFor="name" className="mb-1.5 block text-sm font-medium">Your name</label><input id="name" name="name" autoComplete="name" autoCapitalize="words" required minLength={2} maxLength={120} className="focus-ring min-h-12 w-full touch-manipulation rounded-xl border border-line bg-white px-4 py-3 text-sm" /></div>}
      <div><label htmlFor="email" className="mb-1.5 block text-sm font-medium">Email</label><input id="email" name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={254} className="focus-ring min-h-12 w-full touch-manipulation rounded-xl border border-line bg-white px-4 py-3 text-sm" /></div>
      <div><label htmlFor="password" className="mb-1.5 block text-sm font-medium">Password</label><input id="password" name="password" type="password" autoComplete={isSignup ? "new-password" : "current-password"} required minLength={isSignup ? 12 : undefined} maxLength={128} aria-describedby={isSignup ? "password-help" : undefined} className="focus-ring min-h-12 w-full touch-manipulation rounded-xl border border-line bg-white px-4 py-3 text-sm" />{isSignup && <p id="password-help" className="mt-1.5 text-xs text-muted">Use at least 12 characters.</p>}</div>
      {notice && <p role={notice.kind === "error" ? "alert" : "status"} aria-live={notice.kind === "error" ? "assertive" : "polite"} className="rounded-xl border border-line bg-canvas px-4 py-3 text-sm text-ink">{notice.text}</p>}
      <button type="submit" disabled={busy} className="focus-ring min-h-12 flex w-full touch-manipulation items-center justify-center rounded-xl bg-brand-strong px-4 py-3 text-sm font-semibold text-white active:scale-[.99] disabled:cursor-wait disabled:opacity-60 motion-reduce:transition-none">{busy ? (isSignup ? "Creating account…" : "Signing in…") : isSignup ? "Create account" : "Sign in"}</button>
      {(socialProviders.google || socialProviders.microsoft) && <div className="space-y-2 border-t border-line pt-4">{socialProviders.google && <button type="button" disabled={busy} onClick={() => void signInSocial("google")} className="focus-ring min-h-12 w-full touch-manipulation rounded-xl border border-line px-4 py-3 text-sm font-semibold hover:bg-canvas disabled:opacity-50">Continue with Google</button>}{socialProviders.microsoft && <button type="button" disabled={busy} onClick={() => void signInSocial("microsoft")} className="focus-ring min-h-12 w-full touch-manipulation rounded-xl border border-line px-4 py-3 text-sm font-semibold hover:bg-canvas disabled:opacity-50">Continue with Microsoft</button>}</div>}
      </fieldset>
      <p className="pt-2 text-center text-sm text-muted">{isSignup ? "Already have an account?" : "New to Slotwise?"} <Link className="font-semibold text-brand-strong hover:underline" href={isSignup ? "/login" : "/signup"}>{isSignup ? "Sign in" : "Create an account"}</Link></p>
    </form>
  );
}
