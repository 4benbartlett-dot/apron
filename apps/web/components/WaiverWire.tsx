"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** The 404's joke, told the way the transactions feed tells everything: the
 * address you asked for was waived, and two days later nobody had claimed
 * it. Dates are the reader's today and the 48 hours a waiver runs. */
export function WaiverWire() {
  const path = usePathname() || "/";
  const [days, setDays] = useState<[string, string] | null>(null);
  useEffect(() => {
    const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" });
    const cleared = new Date();
    const waived = new Date(cleared.getTime() - 2 * 86_400_000);
    setDays([fmt(waived), fmt(cleared)]);
  }, []);
  if (!days) return <div className="nf-wire mt-8 h-[74px]" aria-hidden />;
  const shown = path.length > 44 ? `${path.slice(0, 43)}…` : path;
  return (
    <div className="nf-wire mt-8" aria-label="Transactions for this address">
      <div className="nf-row" style={{ animationDelay: "0.5s" }}>
        <span className="nf-date">{days[0]}</span>
        <span className="nf-type text-[var(--tier-second_apron)]">Release</span>
        <span>
          <span className="nf-path">{shown}</span> waived by Over the Apron (OTA) ($0 cap savings)
        </span>
      </div>
      <div className="nf-row" style={{ animationDelay: "1.5s" }}>
        <span className="nf-date">{days[1]}</span>
        <span className="nf-type text-[var(--muted)]">Other</span>
        <span>
          <span className="nf-path">{shown}</span> cleared waivers. No team put in a claim.
        </span>
      </div>
    </div>
  );
}
