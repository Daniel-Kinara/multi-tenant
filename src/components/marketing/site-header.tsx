import Link from "next/link";
import { ArrowUpRight, CalendarDays } from "lucide-react";

const links = [
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/security", label: "Security" },
];

export function SiteHeader() {
  return (
    <header className="relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-5 sm:px-8 lg:px-12">
      <Link href="/" aria-label="Slotwise home" className="focus-ring inline-flex items-center gap-2 rounded-lg font-semibold tracking-tight text-ink">
        <span className="grid size-9 place-items-center rounded-xl bg-brand text-white"><CalendarDays size={18} /></span>
        <span className="text-lg">slotwise</span>
      </Link>
      <nav aria-label="Main navigation" className="hidden items-center gap-8 md:flex">
        {links.map((link) => <Link key={link.href} className="focus-ring rounded-md text-sm text-white/75 transition-colors hover:text-white" href={link.href}>{link.label}</Link>)}
      </nav>
      <div className="hidden items-center gap-5 md:flex">
        <Link href="/login" className="focus-ring rounded-md text-sm text-white/80 transition-colors hover:text-white">Log in</Link>
        <Link href="/signup" className="focus-ring inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-ink transition hover:-translate-y-0.5 hover:bg-glow">
          Get started <ArrowUpRight size={16} />
        </Link>
      </div>
      <details className="group relative md:hidden">
        <summary aria-label="Open navigation menu" className="focus-ring cursor-pointer list-none rounded-full border border-white/20 px-4 py-2 text-sm font-medium text-white">Menu</summary>
        <nav aria-label="Mobile navigation" className="absolute right-0 top-12 grid min-w-48 gap-1 rounded-2xl border border-line bg-white p-2 text-ink shadow-lift">
          {[...links, { href: "/login", label: "Log in" }, { href: "/signup", label: "Get started" }].map((link) => <Link key={link.href} className="rounded-xl px-3 py-2.5 text-sm hover:bg-canvas" href={link.href}>{link.label}</Link>)}
        </nav>
      </details>
    </header>
  );
}
