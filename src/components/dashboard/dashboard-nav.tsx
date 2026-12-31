import Link from "next/link";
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
  return (
    <nav aria-label="Workspace navigation" className={className}>
      {entries.map(({ path, label, icon: Icon }) => <Link key={path} href={`/dashboard/${slug}${path}`} className="focus-ring flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-muted transition hover:bg-emerald-50 hover:text-brand-strong"><Icon size={17} />{label}</Link>)}
    </nav>
  );
}
