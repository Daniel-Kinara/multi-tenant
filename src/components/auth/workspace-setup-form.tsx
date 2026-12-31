"use client";

import Link from "next/link";
import { useActionState } from "react";

import { createOrganizationAction, type OnboardingState } from "@/app/(auth)/onboarding/actions";

const initialState: OnboardingState = { ok: false, message: "" };

export function WorkspaceSetupForm({ appDomain, initialSlug }: { appDomain: string; initialSlug?: string }) {
  const [state, action, pending] = useActionState(createOrganizationAction, initialState);
  return (
    <form action={action} className="mt-7 space-y-4">
      <div><label className="mb-1.5 block text-sm font-medium" htmlFor="workspace-name">Workspace name</label><input className="focus-ring w-full rounded-xl border border-line bg-white px-4 py-3 text-sm" id="workspace-name" name="name" required minLength={2} maxLength={160} autoComplete="organization" /></div>
      <div><label className="mb-1.5 block text-sm font-medium" htmlFor="workspace-slug">Workspace address</label><div className="flex items-center rounded-xl border border-line bg-white px-3"><input className="focus-ring min-w-0 flex-1 rounded-xl py-3 text-sm" id="workspace-slug" name="slug" pattern="[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?" minLength={2} maxLength={63} required autoCapitalize="none" autoCorrect="off" defaultValue={initialSlug} /><span className="shrink-0 text-xs text-muted">.{appDomain}</span></div></div>
      <div><label className="mb-1.5 block text-sm font-medium" htmlFor="timezone">Default timezone</label><select className="focus-ring w-full rounded-xl border border-line bg-white px-4 py-3 text-sm" id="timezone" name="defaultTimezone" defaultValue="America/New_York"><option value="America/New_York">America/New_York</option><option value="America/Chicago">America/Chicago</option><option value="America/Denver">America/Denver</option><option value="America/Los_Angeles">America/Los_Angeles</option><option value="Europe/London">Europe/London</option><option value="Africa/Nairobi">Africa/Nairobi</option><option value="Asia/Singapore">Asia/Singapore</option><option value="Australia/Sydney">Australia/Sydney</option></select></div>
      <div><label className="mb-1.5 block text-sm font-medium" htmlFor="currency">Currency</label><select className="focus-ring w-full rounded-xl border border-line bg-white px-4 py-3 text-sm" id="currency" name="currency" defaultValue="USD"><option value="USD">USD · US Dollar</option><option value="EUR">EUR · Euro</option><option value="GBP">GBP · Pound Sterling</option><option value="KES">KES · Kenyan Shilling</option><option value="AUD">AUD · Australian Dollar</option><option value="CAD">CAD · Canadian Dollar</option></select></div>
      {state.message && <p role="status" aria-live="polite" className={`rounded-xl px-4 py-3 text-sm ${state.ok ? "bg-emerald-50 text-brand-strong" : "bg-rose-50 text-rose-800"}`}>{state.message}{state.ok && <> <Link href="/dashboard" className="font-semibold underline">Open dashboard</Link></>}</p>}
      <button disabled={pending} className="focus-ring flex w-full justify-center rounded-xl bg-brand-strong px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand disabled:opacity-60">{pending ? "Creating workspace…" : "Create workspace"}</button>
      <p className="text-xs leading-5 text-muted">By creating a workspace, you confirm that you are authorized to manage it. You can connect payouts after setup.</p>
    </form>
  );
}
