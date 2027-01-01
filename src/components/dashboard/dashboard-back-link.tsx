"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";

export function DashboardBackLink({ slug }: { slug: string }) {
  const pathname = usePathname();
  const overviewPath = `/dashboard/${slug}`;

  if (pathname === overviewPath) return null;

  return (
    <Link
      href={overviewPath}
      className="focus-ring dashboard-interactive mb-4 inline-flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium text-muted hover:bg-white hover:text-brand-strong"
    >
      <ArrowLeft aria-hidden="true" size={16} />
      Back to overview
    </Link>
  );
}
