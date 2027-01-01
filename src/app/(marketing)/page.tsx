import Link from "next/link";
import { ArrowRight, ArrowUpRight, CalendarCheck2, Clock3, ShieldCheck, Sparkles } from "lucide-react";
import { getRoutingEnv } from "@/lib/routing-env";

const benefits = [
  { icon: CalendarCheck2, title: "A calendar people can trust", body: "Timezone-aware availability keeps your schedule readable for you and your clients." },
  { icon: ShieldCheck, title: "Deposits without awkward follow-ups", body: "Set a clear deposit and cancellation policy before a client confirms." },
  { icon: Clock3, title: "Less admin between appointments", body: "Reminders, team calendars, and booking details stay in one place." },
];

export default function HomePage() {
  const appDomain = getRoutingEnv().APP_DOMAIN;
  return (
    <main>
      <section className="relative isolate overflow-hidden bg-ink text-white">
        <div className="hero-grid pointer-events-none absolute inset-0 opacity-70" />
        <div className="pointer-events-none absolute -bottom-64 left-1/2 h-[31rem] w-[115%] -translate-x-1/2 rounded-[50%] bg-gradient-to-t from-emerald-950 via-teal-800 to-teal-300/80 blur-[2px]" />
        <div className="pointer-events-none absolute -bottom-72 left-1/2 h-[29rem] w-[115%] -translate-x-1/2 rounded-[50%] bg-ink" />
        <div className="relative mx-auto grid min-h-[690px] max-w-7xl items-center gap-12 px-5 pb-24 pt-16 sm:px-8 lg:grid-cols-[1.05fr_.95fr] lg:px-12 lg:pb-32 lg:pt-20">
          <div className="animate-enter max-w-2xl">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-emerald-100">
              <Sparkles size={14} /> Calm scheduling for busy teams
            </div>
            <h1 className="max-w-2xl text-5xl font-semibold leading-[1.04] tracking-[-.055em] sm:text-6xl lg:text-7xl">More time for the work that brings people back.</h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-white/70 sm:text-lg">Appointments, deposits, and reminders in one clear flow—built for clinics, studios, and independent providers.</p>
            <form action="/signup" className="mt-9 flex max-w-xl flex-col gap-3 rounded-2xl border border-white/10 bg-white/5 p-2 backdrop-blur sm:flex-row">
              <label className="sr-only" htmlFor="workspace-name">Choose a workspace address</label>
              <div className="flex min-w-0 flex-1 items-center gap-2 px-3 text-sm text-white/60">
                <input id="workspace-name" name="slug" pattern="[a-z0-9-]{2,63}" maxLength={63} placeholder="your-workspace" className="focus-ring min-w-0 flex-1 rounded-md bg-transparent py-2 text-white placeholder:text-white/45" />
                <span className="shrink-0">.{appDomain}</span>
              </div>
              <button className="focus-ring inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:-translate-y-0.5 hover:bg-glow">Get started <ArrowUpRight size={16} /></button>
            </form>
            <p className="mt-3 text-xs text-white/50">Claim and verify your workspace address during setup.</p>
            <div className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-xs text-white/55">
              <span className="inline-flex items-center gap-2"><span className="size-1.5 rounded-full bg-glow" /> No card needed to set up</span>
              <span className="inline-flex items-center gap-2"><span className="size-1.5 rounded-full bg-glow" /> Built for mobile and desktop</span>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-[450px] animate-drift lg:justify-self-end">
            <div className="absolute -inset-5 rounded-[2rem] bg-emerald-400/15 blur-3xl" />
            <div className="relative overflow-hidden rounded-[1.8rem] border border-white/15 bg-white p-5 text-ink shadow-2xl sm:p-6">
              <div className="flex items-center justify-between border-b border-line pb-5">
                <div><p className="text-xs text-muted">Sample schedule · one day</p><h2 className="mt-1 text-lg font-semibold">Your day, at a glance</h2></div>
                <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-brand"><CalendarCheck2 size={19} /></span>
              </div>
              <div className="mt-5 flex items-center justify-between rounded-2xl bg-canvas p-4">
                <div><p className="text-xs text-muted">Next appointment</p><p className="mt-1 font-semibold">Initial consultation</p><p className="mt-1 text-xs text-muted">Maya R. · 10:30 AM</p></div>
                <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-brand-strong">Confirmed</span>
              </div>
              <div className="mt-5 space-y-4">
                {[{time:"10:30",title:"Initial consultation",name:"Maya R."},{time:"12:00",title:"Follow-up visit",name:"Jordan K."},{time:"14:15",title:"Studio session",name:"Sam T."}].map((item) => (
                  <div key={item.time} className="flex items-center gap-3">
                    <span className="w-12 text-xs tabular-nums text-muted">{item.time}</span>
                    <span className="h-9 w-1 rounded-full bg-brand/35" />
                    <div className="min-w-0"><p className="truncate text-sm font-medium">{item.title}</p><p className="text-xs text-muted">{item.name}</p></div>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex items-center justify-between rounded-xl border border-line px-4 py-3">
                <span className="text-sm text-muted">Sample deposit total</span><strong className="text-sm">$240.00</strong>
              </div>
            </div>
            <div className="absolute -left-4 top-12 hidden rounded-2xl border border-white/10 bg-white/10 px-4 py-3 text-sm text-white shadow-xl backdrop-blur sm:block"><span className="font-medium">A new booking</span><span className="ml-2 text-white/60">just came in</span></div>
          </div>
        </div>
      </section>

      <section className="relative z-10 mx-auto -mt-2 max-w-7xl px-5 pb-20 sm:px-8 lg:px-12">
        <div className="grid gap-4 rounded-3xl border border-line bg-white p-5 shadow-lift sm:grid-cols-3 sm:p-8">
          {benefits.map(({ icon: Icon, title, body }) => <article key={title} className="rounded-2xl p-4 transition duration-300 hover:-translate-y-1 hover:bg-canvas"><span className="grid size-11 place-items-center rounded-xl bg-emerald-50 text-brand"><Icon size={21} /></span><h2 className="mt-5 text-base font-semibold">{title}</h2><p className="mt-2 text-sm leading-6 text-muted">{body}</p></article>)}
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-12 px-5 pb-24 sm:px-8 lg:grid-cols-2 lg:items-center lg:px-12">
        <div><p className="text-sm font-semibold uppercase tracking-[.16em] text-brand">A better booking rhythm</p><h2 className="mt-4 max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl">A little less chasing. A lot more showing up.</h2><p className="mt-5 max-w-xl leading-7 text-muted">Give clients a simple way to book, keep your team on the same page, and protect time that matters with a deposit policy that is clear before checkout.</p><Link className="focus-ring mt-7 inline-flex items-center gap-2 rounded-lg font-semibold text-brand-strong hover:gap-3" href="/features">Explore the platform <ArrowRight size={17} /></Link></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-3xl bg-brand-strong p-6 text-white sm:col-span-2"><p className="text-sm text-emerald-100">The client experience</p><p className="mt-8 max-w-lg text-2xl font-medium leading-snug">Choose a service, find a time, understand the policy, and confirm in a few clear steps.</p><div className="mt-8 flex gap-2"><span className="h-1.5 w-10 rounded-full bg-glow" /><span className="h-1.5 w-5 rounded-full bg-white/30" /><span className="h-1.5 w-5 rounded-full bg-white/30" /></div></div>
          <div className="rounded-3xl border border-line bg-white p-6"><p className="text-sm text-muted">Provider timezone</p><p className="mt-3 text-lg font-semibold">Africa / Nairobi</p><p className="mt-2 text-sm text-muted">Kenya time is shown clearly beside the appointment.</p></div>
          <div className="rounded-3xl border border-line bg-white p-6"><p className="text-sm text-muted">Deposit policy</p><p className="mt-3 text-lg font-semibold">Simple and visible</p><p className="mt-2 text-sm text-muted">Set a fixed amount or a percentage per service.</p></div>
        </div>
      </section>
      <section className="bg-ink px-5 py-16 text-white sm:px-8 lg:px-12"><div className="mx-auto flex max-w-7xl flex-col gap-7 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm text-emerald-200">Start with your schedule</p><h2 className="mt-2 text-3xl font-semibold tracking-tight">Make booking feel easy again.</h2></div><Link className="focus-ring inline-flex items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-ink transition hover:bg-glow" href="/signup">Create a workspace <ArrowUpRight size={17} /></Link></div></section>
    </main>
  );
}
