"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DAILY_ON } from "@/lib/dailyOn";

// Six items, deliberately. Transactions, Draft picks and Deadlines moved to the
// footer — they're reference pages you go looking for, not places you navigate
// mid-build, and the header was too crowded to read at a glance. The Daily is
// a seventh when it is on: the one page meant to be opened every day.
const NAV = [
  { href: "/", label: "Trade board" },
  ...(DAILY_ON ? [{ href: "/daily", label: "Daily" }] : []),
  { href: "/guide", label: "How to play" },
  { href: "/glossary", label: "Glossary" },
  { href: "/league", label: "League" },
  { href: "/standings", label: "Standings" },
  // "About", not "Contact": it is where someone looks to learn what this is
  // and who made it. The contact lines are still on it.
  { href: "/about", label: "About" },
];

/** Header nav with a real active state: the accent rule sits fully drawn
 * under the current page and sketches in on hover elsewhere. */
export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[13.5px]">
      {NAV.map((n) => {
        const active = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={`nav-link rounded-md px-2.5 py-1 ${
              active
                ? "nav-active font-semibold text-[var(--text)]"
                : "text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
