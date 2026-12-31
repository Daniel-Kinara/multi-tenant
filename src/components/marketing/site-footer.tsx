import Link from "next/link";
import { getEnv } from "@/lib/env";

export function SiteFooter() {
  const supportEmail = getEnv().SUPPORT_EMAIL;
  return (
    <footer className="border-t border-line bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-8 text-sm text-muted sm:px-8 md:flex-row md:items-center md:justify-between lg:px-12">
        <p>© {new Date().getFullYear()} Slotwise. Thoughtful scheduling for real people.</p>
        <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-6 gap-y-2">
          <Link className="hover:text-ink" href="/security">Security</Link>
          <Link className="hover:text-ink" href="/legal/privacy">Privacy</Link>
          <Link className="hover:text-ink" href="/legal/terms">Terms</Link>
          {supportEmail ? <a className="hover:text-ink" href={`mailto:${supportEmail}`}>Contact</a> : <span>Support email to be configured</span>}
        </nav>
      </div>
    </footer>
  );
}
