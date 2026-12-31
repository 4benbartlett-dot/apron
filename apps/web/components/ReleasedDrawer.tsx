"use client";

import { useState } from "react";
import { shortDate } from "@apron/cba-engine";
import { TeamLogo } from "@/components/TeamLogo";
import { C, SIM_DATE, isRowDSigning, signableFrom, teamMeta, teamNickname, type FreeAgent } from "@/lib/league";
import { boardReleases } from "@/lib/released";
import { signingMarket, type MarketTeam } from "@/lib/buyout";
import { fmtM } from "@/lib/format";
import type { useLeague } from "@/lib/store";

const short = (n: number) => (Math.abs(n) < 1_000_000 ? `$${Math.round(Math.abs(n) / 1000)}K` : fmtM(Math.abs(n)));

/** Why a team can't sign him, in a few words. */
function whyNot(t: MarketTeam): string {
  const said = t.bars.map((b) =>
    b.payroll ? (t.room < 0 ? `${short(t.room)} over the first apron` : `${short(t.room)} under the first apron, less than a minimum deal adds`) : b.short,
  );
  if (!said.length && t.overHardCap) said.push("No room for a minimum deal under its hard cap");
  return said.join(". ");
}

/**
 * What comes after a buyout: he is a free agent, and this is who can sign him.
 * Every team opens the signing sheet for him, the ones that can't included,
 * because the sheet gives the rule in full.
 */
export function ReleasedDrawer({
  fa,
  lg,
  onSign,
  onClose,
}: {
  fa: FreeAgent;
  lg: ReturnType<typeof useLeague>;
  onSign: (team: string) => void;
  onClose: () => void;
}) {
  const [showBarred, setShowBarred] = useState(false);
  const market = signingMarket(fa, {
    moves: lg.moves,
    salaryOf: lg.teamSalary,
    apronOf: (t) => lg.capSheet(t).apronSalary,
    holdsOf: lg.teamHolds,
    hardCapOf: lg.hardCapOf,
    rosterSize: (t) => lg.roster(t).length,
  });
  const can = market.filter((t) => !t.bars.length && !t.overHardCap).sort((a, b) => Number(a.rosterFull) - Number(b.rosterFull) || b.offer - a.offer || b.room - a.room);
  const cant = market.filter((t) => t.bars.length || t.overHardCap).sort((a, b) => teamMeta(a.team).name.localeCompare(teamMeta(b.team).name));
  const onBoard = boardReleases(lg.moves).find((r) => r.playerId === fa.playerId);
  const from = signableFrom(fa);

  const row = (t: MarketTeam, ok: boolean) => (
    <button
      key={t.team}
      onClick={() => onSign(t.team)}
      className="mb-1 flex w-full items-center gap-2.5 rounded-md bg-[var(--panel-2)] px-2.5 py-2 text-left hover:brightness-95"
    >
      <TeamLogo id={t.team} size={22} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{teamMeta(t.team).name}</span>
        <span className="block text-[11px] leading-snug text-[var(--muted)]">
          {ok ? `${t.offer ? t.via : "Minimum contract"}${t.rosterFull ? " · roster full, waive a player first" : ""}` : whyNot(t)}
        </span>
      </span>
      {ok && (
        <span className="tabular shrink-0 text-xs font-semibold text-[var(--tier-below_cap)]">{t.offer ? `up to ${fmtM(t.offer)}` : "minimum"}</span>
      )}
    </button>
  );

  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[-8px_0_24px_rgba(33,29,19,0.08)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] p-4">
        <h2 className="text-sm font-semibold">Who can sign {fa.playerName}?</h2>
        <button onClick={onClose} aria-label="Close" className="text-[var(--muted)] hover:text-[var(--text)]">✕</button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        <p className="text-[12.5px] leading-snug text-[var(--muted)]">
          The {teamNickname(fa.priorTeam)} {onBoard?.boughtOut ? "bought him out" : "let him go"}{fa.terminated && fa.terminated.on !== SIM_DATE ? ` on ${shortDate(fa.terminated.on)}` : ""}. {from > SIM_DATE ? `If no team claims him off waivers, he can sign from ${shortDate(from)}.` : "He has cleared waivers."}
          {isRowDSigning(fa) &&
            ` His contract paid more than the ${fmtM(C.nonTaxpayerMLE)} mid-level, so his new team has to finish under the first apron (Art. VII §2(e)(4)).${onBoard?.boughtOut ? " Giving money back doesn't change that." : ""}`}
        </p>
        <div className="label mb-1.5 mt-4">{can.length} teams can</div>
        {can.map((t) => row(t, true))}
        {cant.length > 0 && (
          <>
            <button onClick={() => setShowBarred((v) => !v)} aria-expanded={showBarred} className="label mb-1.5 mt-3 flex w-full items-center justify-between hover:text-[var(--text)]">
              <span>{cant.length} teams can&apos;t</span>
              <span className="normal-case tracking-normal text-[var(--accent-ink)] underline underline-offset-2">{showBarred ? "Hide" : "See why"}</span>
            </button>
            {showBarred && cant.map((t) => row(t, false))}
          </>
        )}
      </div>
    </div>
  );
}
