"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, CalendarDays, CreditCard, Puzzle, Settings2, Users, Wrench, Clock3 } from "lucide-react";

const entries = [
  { path: "", label: "Overview", icon: Activity },
  { path: "/calendar", label: "Calendar", icon: CalendarDays },
  { path: "/bookings", label: "Bookings", icon: Clock3 },
  { path: "/services", label: "Services", icon: Wrench },
  { path: "/availability", label: "Availability", icon: CalendarDays },
  { path: "/integrations", label: "Integrations", icon: Puzzle },
  { path: "/team", label: "Team", icon: Users },
  { path: "/payouts", label: "Payouts", icon: CreditCard },
  { path: "/settings", label: "Settings", icon: Settings2 },
];

export function DashboardNav({ slug, className = "" }: { slug: string; className?: string }) {
  const pathname = usePathname();
  const basePath = `/dashboard/${slug}`;

  return (
    <nav aria-label="Workspace navigation" className={className}>
      {entries.map(({ path, label, icon: Icon }) => {
        const href = `${basePath}${path}`;
        const active = path === "" ? pathname === basePath : pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={path}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`focus-ring dashboard-interactive flex min-h-10 shrink-0 items-center gap-2.5 rounded-xl border-l-2 px-3 py-2 text-sm ${active ? "border-brand bg-brand-soft font-semibold text-brand-strong" : "border-transparent text-muted hover:bg-canvas hover:text-ink"}`}
          >
            <Icon aria-hidden="true" size={17} className={active ? "text-brand" : ""} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
