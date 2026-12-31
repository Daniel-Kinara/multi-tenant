import Link from "next/link";
import { CalendarDays } from "lucide-react";
import type { ReactNode } from "react";

export default function AuthLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <main className="relative grid min-h-screen overflow-hidden bg-canvas lg:grid-cols-[1fr_.8fr]">
      <section className="relative flex flex-col bg-ink px-6 py-6 text-white sm:px-10 lg:px-14">
        <Link className="focus-ring inline-flex w-fit items-center gap-2 rounded-lg font-semibold" href="/"><span className="grid size-9 place-items-center rounded-xl bg-brand"><CalendarDays size={18} /></span>slotwise</Link>
        <div className="relative z-10 my-auto max-w-xl py-12"><p className="text-sm font-semibold uppercase tracking-[.16em] text-emerald-200">Appointments made easier</p><h1 className="mt-5 text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Give good work a better rhythm.</h1><p className="mt-5 max-w-lg text-base leading-7 text-white/65">Keep bookings, deposits, and reminders together, with a clear view of the day ahead.</p></div>
        <p className="text-xs text-white/45">Secure sessions · Clear booking policies · Built for teams</p>
      </section>
      <section className="flex items-center justify-center px-5 py-12 sm:px-10"><div className="w-full max-w-md rounded-3xl border border-line bg-white p-6 shadow-lift sm:p-9">{children}</div></section>
    </main>
  );
}
