"use client";

import { useEffect, useRef, useState } from "react";
import { shortDate, type Contract } from "@apron/cba-engine";
import { rulingDateLabel } from "@apron/data";
import { ROSTER_LIMIT, SEASON_LENGTH, SIM_DATE, YEAR, rosterLimitOn, teamNickname } from "@/lib/league";
import { fmtFull, fmtM } from "@/lib/format";
import { lastFiling, monitoringOn, teamForm } from "@/lib/teamPage";
import { leagueToast } from "@/components/SiteEggs";
import { teamColors } from "@/components/TeamLogo";

/** Small things on the team page, each read off the data: the last ten
 * results, whether there is a roster spot, how long since the front office
 * filed anything, and who is still being paid to be somewhere else. */

const GAMES = 82;
const still = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const noYear = (iso: string) => shortDate(iso).replace(/, \d{4}$/, "");

/** The last ten as dots, and the run they end on. Three in a row either way
 * gets a color. */
export function FormStrip({ team }: { team: string }) {
  const { last, streak } = teamForm(team);
  if (!streak) return null;
  const wins = last.filter((r) => r === "W").length;
  const verb = streak.kind === "W" ? "Won" : "Lost";
  const run = streak.n === 1 ? `${verb} the last one` : `${verb} ${streak.n} in a row`;
  const heat = streak.n >= 3 ? (streak.kind === "W" ? " tp-hot" : " tp-cold") : "";
  return (
    <div className="tp-form" title={`Last ${last.length}: ${wins}-${last.length - wins}. ${run}.`}>
      <span className="tp-dots" aria-hidden>
        {last.map((r, i) => (
          <i key={i} className={r === "W" ? "w" : "l"} style={{ animationDelay: `${120 + i * 45}ms` }} />
        ))}
      </span>
      <span className={`tp-streak${heat}`}>
        {streak.kind}
        {streak.n}
      </span>
    </div>
  );
}

/** A motel sign for the roster: lit when every standard spot is taken. */
export function VacancySign({ count }: { count: number }) {
  const limit = rosterLimitOn();
  const open = limit - count;
  const rule =
    limit === ROSTER_LIMIT.season
      ? `${limit} standard contracts is the in-season limit.`
      : `${limit} players is the offseason limit.`;
  if (open <= 0)
    return (
      <span className="tp-vacancy full" title={rule}>
        <b>No</b> vacancy
      </span>
    );
  return (
    <span className="tp-vacancy" title={`${rule} ${open} open.`}>
      Vacancy · {open}
    </span>
  );
}

/** A team under a league-office monitoring program is being recorded. */
export function MonitorTag({ team }: { team: string }) {
  const m = monitoringOn(team, SIM_DATE);
  if (!m) return null;
  return (
    <span className="tp-rec" title={`${m.text} Ruling of ${rulingDateLabel(m.since)}.`}>
      <i aria-hidden />
      Monitored · year {m.year} of {m.of}
    </span>
  );
}

/** The shop-floor sign: days since this front office last filed anything,
 * counted to the data's date, with the filing under it. */
export function FilingSign({ team }: { team: string }) {
  const f = lastFiling(team, SIM_DATE);
  const days = f?.days ?? 0;
  const [shown, setShown] = useState(days);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setShown(days);
    const el = box.current;
    if (!el || days === 0 || still() || typeof IntersectionObserver === "undefined") return;
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const t0 = performance.now();
        const dur = Math.min(1100, 320 + days * 28);
        const tick = (now: number) => {
          const k = Math.min(1, (now - t0) / dur);
          setShown(Math.round(days * (1 - Math.pow(1 - k, 3))));
          if (k < 1) raf = requestAnimationFrame(tick);
        };
        setShown(0);
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [days, team]);
  if (!f) return null;
  return (
    <div ref={box} className="tp-sign" title={f.row.detail}>
      <span className="tp-sign-n tabular">{shown}</span>
      <span className="min-w-0">
        <span className="tp-sign-head">
          {days === 1 ? "day" : "days"} since the {teamNickname(team)} last filed a transaction
        </span>
        <span className="tp-sign-row">
          {noYear(f.iso)} · {f.row.type} · {f.row.player} · counted to {noYear(SIM_DATE)}
        </span>
      </span>
    </div>
  );
}

/** Roster pay three ways: the season, a game of it, a day of it. */
export type PayUnit = "season" | "game" | "day";
const NEXT_UNIT: Record<PayUnit, PayUnit> = { season: "game", game: "day", day: "season" };
const UNIT_LABEL: Record<PayUnit, string> = { season: "per season", game: "per game", day: "per day" };
const UNIT_RULE: Record<PayUnit, string> = {
  season: `Salary for ${YEAR}.`,
  game: `Salary ÷ ${GAMES} games.`,
  day: `Salary ÷ ${SEASON_LENGTH} days of the regular season.`,
};

export function payIn(unit: PayUnit, salary: number): string {
  if (unit === "season") return fmtM(salary);
  return fmtFull(Math.round(salary / (unit === "game" ? GAMES : SEASON_LENGTH)));
}

export function PayToggle({ unit, onChange }: { unit: PayUnit; onChange: (u: PayUnit) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(NEXT_UNIT[unit])}
      title={`${UNIT_RULE[unit]} Click for ${UNIT_LABEL[NEXT_UNIT[unit]]}.`}
      className="tp-pay tabular"
    >
      {UNIT_LABEL[unit]} <span aria-hidden>⇄</span>
    </button>
  );
}

const salaryNow = (c: Contract) => c.years.find((y) => y.leagueYear === YEAR)?.salary ?? 0;

/** Dead money: on the sheet, off the roster. Each charge keeps a ghost. */
export function PayrollGhosts({ rows, unit }: { rows: Contract[]; unit: PayUnit }) {
  if (!rows.length) return null;
  return (
    <div className="mt-3">
      <div className="label mb-1 !text-[10px]">Dead money · off the roster, on the sheet</div>
      <div className="space-y-1">
        {rows.map((c, i) => (
          <div
            key={`${c.playerId}-${i}`}
            className="flex items-center justify-between rounded-md border border-dashed border-[var(--border)] px-2.5 py-1.5 text-sm text-[var(--muted)]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <svg viewBox="0 0 14 16" className="tp-ghost" style={{ animationDelay: `${(i % 5) * -640}ms` }} aria-hidden>
                <path
                  d="M7 1C3.7 1 1.5 3.4 1.5 6.6V15l1.9-1.6L5.2 15 7 13.4 8.8 15l1.8-1.6 1.9 1.6V6.6C12.5 3.4 10.3 1 7 1Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
                <circle cx="5.1" cy="6.6" r="0.95" fill="currentColor" />
                <circle cx="8.9" cy="6.6" r="0.95" fill="currentColor" />
              </svg>
              <span className="truncate">{c.playerName}</span>
            </span>
            <span key={unit} className="tabular tp-roll shrink-0" style={{ animationDelay: `${i * 22}ms` }}>
              {payIn(unit, salaryNow(c))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Three quick taps on the header logo: streamers in the team's colors, and
 * a note from the league office about how much the cap cares. */
export function useRally(team: string): () => void {
  const taps = useRef<number[]>([]);
  return () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 1300), now];
    if (taps.current.length < 3) return;
    taps.current = [];
    rally(team);
  };
}

export function rally(team: string) {
  if (typeof document === "undefined" || document.querySelector(".egg-rally")) return;
  leagueToast(
    "Noise",
    `The salary cap does not respond to crowd noise. The ${teamNickname(team)} thank you anyway.`,
    "green",
    "Three quick taps on a team's logo.",
  );
  const colors = teamColors(team);
  if (!colors || still()) return;
  const wrap = document.createElement("div");
  wrap.className = "egg-rally";
  wrap.setAttribute("aria-hidden", "true");
  // Placed by arithmetic, like the snow: the same streamers for everyone.
  let strips = "";
  for (let i = 0; i < 54; i++) {
    const x = (i * 61.8) % 100;
    const dur = 2300 + ((i * 290) % 1900);
    const delay = (i * 97) % 1300;
    const drift = ((i * 37) % 160) - 80;
    const spin = (i % 2 ? 1 : -1) * (360 + ((i * 53) % 540));
    const tall = 12 + ((i * 5) % 10);
    strips +=
      `<i style="left:${x.toFixed(1)}%;height:${tall}px;background:${colors[i % 3 === 2 ? 1 : 0]};` +
      `--dx:${drift}px;--rot:${spin}deg;animation-duration:${dur}ms;animation-delay:${delay}ms"></i>`;
  }
  wrap.innerHTML = strips;
  document.body.appendChild(wrap);
  setTimeout(() => wrap.remove(), 5800);
}
