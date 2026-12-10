"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { DailyDay, DailyLines, DailyPuzzle, PuzzleSide } from "@apron/data";
import { DAILY_KEY } from "@/lib/storageKeys";
import { provision } from "@/lib/provisions";
import { TeamLogo } from "@/components/TeamLogo";
import { EMPTY, LEGAL, LEVEL_NAME, answer, isOver, leagueDay, optionLabel, readResult, scoreOf, shareText, tally, untilNext, type DailyResult } from "@/lib/dailyShared";

/*
 * The Daily: five trades, and for each the board's question. One answer per
 * trade, so a day is five squares, green or red. The puzzles are stored, so
 * this page loads no rosters and no engine; each ruling was made when its
 * puzzle was.
 */

type Results = Record<string, DailyResult>;

function load(): Results {
  try {
    const raw = JSON.parse(localStorage.getItem(DAILY_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object") return {};
    const out: Results = {};
    for (const [day, r] of Object.entries(raw as Record<string, unknown>)) {
      const read = /^\d{4}-\d{2}-\d{2}$/.test(day) ? readResult(r) : null;
      if (read) out[day] = read;
    }
    return out;
  } catch {
    return {};
  }
}
function save(r: Results) {
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify(r));
  } catch {
    /* a private window: the game still plays, it just isn't remembered */
  }
}

const M = (n: number) => `$${(n / 1e6).toFixed(1)}M`;
const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

/** A payroll on the league's ruler: the cap, the tax line and the two aprons,
 * where the team is now, and a mark for where the trade would leave it. */
function Ruler({ side, lines }: { side: PuzzleSide; lines: DailyLines }) {
  const lo = lines.cap * 0.82;
  const hi = lines.secondApron * 1.05;
  const at = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
  const tier =
    side.payroll > lines.secondApron ? "second_apron" : side.payroll > lines.firstApron ? "first_apron" : side.payroll > lines.tax ? "taxpayer" : side.payroll > lines.cap ? "over_cap" : "below_cap";
  const ticks: [number, string][] = [
    [lines.cap, "Cap"],
    [lines.tax, "Tax"],
    [lines.firstApron, "1A"],
    [lines.secondApron, "2A"],
  ];
  const moved = Math.abs(side.after - side.payroll) > 50_000;
  return (
    <div
      className="mt-2"
      role="img"
      aria-label={`Payroll ${M(side.payroll)} now, ${M(side.after)} after the trade. Salary cap ${M(lines.cap)}, tax line ${M(lines.tax)}, first apron ${M(lines.firstApron)}, second apron ${M(lines.secondApron)}.`}
    >
      <div className="relative h-[9px] w-full rounded-[3px] border border-[var(--border)] bg-[var(--panel-2)]">
        <div className="absolute left-0 top-0 h-full rounded-l-[2px]" style={{ width: at(side.payroll), background: `var(--tier-${tier})`, opacity: 0.85 }} />
        {ticks.map(([v]) => (
          <div key={v} className="absolute top-[-3px] h-[13px] w-px bg-[var(--text)] opacity-45" style={{ left: at(v) }} />
        ))}
        {moved && (
          <div
            className="absolute top-[-5px] h-[17px] w-[3px] -translate-x-1/2 rounded-full bg-[var(--text)]"
            style={{ left: at(side.after) }}
            title={`After the trade: ${M(side.after)}`}
          />
        )}
      </div>
      <div className="relative mt-1 h-3.5 text-[9.5px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)]">
        {ticks.map(([v, label], i) => (
          // The tax line and the first apron sit close together; nudge the pair apart.
          <span key={label} className="absolute -translate-x-1/2" style={{ left: `calc(${at(v)} + ${i === 1 ? -5 : i === 2 ? 5 : 0}px)` }}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Side({ side, lines }: { side: PuzzleSide; lines: DailyLines }) {
  const change = side.after - side.payroll;
  return (
    <div className="panel flex-1 overflow-hidden">
      <div className="flex items-center gap-2.5 border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5">
        <TeamLogo id={side.team} size={26} />
        <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--muted)]">{side.teamName} send</div>
      </div>
      <ul className="divide-y divide-[var(--border)]/60">
        {side.sends.map((a) => (
          <li key={a.name} className="px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[15px] font-semibold leading-snug">{a.name}</span>
              {a.salary != null && <span className="tabular shrink-0 text-[13.5px] text-[var(--muted)]">{M(a.salary)}</span>}
            </div>
            {a.note && <div className="mt-0.5 text-[12px] leading-snug text-[var(--muted)]">{a.note.charAt(0).toUpperCase() + a.note.slice(1)}</div>}
          </li>
        ))}
      </ul>
      <div className="border-t border-[var(--border)] px-4 py-3 text-[12.5px] leading-snug">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[var(--muted)]">Payroll</span>
          <span className="tabular">
            <span className="font-semibold">{M(side.payroll)}</span>
            {Math.abs(change) > 50_000 && <span className="text-[var(--muted)]"> → {M(side.after)} after</span>}
          </span>
        </div>
        <Ruler side={side} lines={lines} />
        <div className="mt-1 text-[var(--muted)]">{side.position}</div>
        <div className={side.hardCap ? "font-semibold text-[var(--tier-first_apron)]" : "text-[var(--muted)]"}>{side.hardCap ?? "Not hard-capped"}</div>
        <div className="text-[var(--muted)]">
          {side.exceptions.length ? `Unused trade exceptions: ${side.exceptions.map(M).join(", ")}` : "No unused trade exceptions"}
        </div>
      </div>
    </div>
  );
}

/** What the board ruled on one trade, after it has been answered. */
function Ruling({ puzzle, pick, showBoardLink }: { puzzle: DailyPuzzle; pick: string; showBoardLink: boolean }) {
  const legal = puzzle.answer === LEGAL;
  const right = pick === puzzle.answer;
  const answered = provision(puzzle.answer);
  return (
    <div className="panel relative mt-5 overflow-hidden px-5 py-6 sm:px-7" aria-live="polite">
      <span aria-hidden className={`stamp stamp-in absolute right-5 top-5 text-[14px] ${legal ? "text-[var(--tier-below_cap)]" : "text-[var(--tier-second_apron)]"}`}>
        {legal ? "Legal" : "Blocked"}
      </span>
      <div className={`text-[12px] font-bold uppercase tracking-[0.06em] ${right ? "text-[var(--tier-below_cap)]" : "text-[var(--tier-second_apron)]"}`}>
        {right ? "Right" : "Not this time"}
      </div>
      <h2 className="mt-1 max-w-[78%] text-[19px] font-bold leading-snug">{legal ? "Nothing stops it." : (answered?.name ?? optionLabel(puzzle.answer))}</h2>

      {!right && (
        <p className="mt-3 max-w-2xl text-[13.5px] leading-relaxed">
          <span className="font-semibold">You said {pick === LEGAL ? "it was legal" : optionLabel(pick).toLowerCase()}.</span>{" "}
          {puzzle.whyNot[pick] ?? "That rule is not what decides it."}
        </p>
      )}

      {legal ? (
        <p className="mt-3 max-w-2xl text-[14px] leading-relaxed">
          Each team takes back salary it is allowed to take, nobody in it is inside a freeze, and neither team ends over a line it is capped at. Some trades
          that look lopsided are fine.
        </p>
      ) : (
        <>
          <p className="mt-3 max-w-2xl text-[14px] leading-relaxed">{/[.!?)]$/.test(puzzle.reason) ? puzzle.reason : `${puzzle.reason}.`}</p>
          {answered && (
            <div className="mt-4 max-w-2xl border-l-2 border-[var(--border-strong)] pl-4">
              <p className="text-[13.5px] leading-relaxed text-[var(--muted)]">{answered.plain}</p>
              {answered.text && <p className="mt-2 text-[13px] italic leading-relaxed">&ldquo;{answered.text}&rdquo;</p>}
              <p className="mt-2 text-[12px] text-[var(--muted)]">
                {answered.cite} ·{" "}
                <Link href={`/rules#${answered.id}`} className="font-semibold text-[var(--accent-ink)] hover:underline">
                  the rule in full
                </Link>
              </p>
            </div>
          )}
        </>
      )}
      {showBoardLink && (
        <p className="mt-4 text-[13px]">
          <Link href={`/?t=${puzzle.token}`} className="font-semibold text-[var(--accent-ink)] hover:underline">
            Open this trade on the board →
          </Link>
        </p>
      )}
    </div>
  );
}

export function DailyGame({ day, lines, isToday, earlier, later }: { day: DailyDay; lines: DailyLines; isToday: boolean; earlier: string | null; later: string | null }) {
  // Results live in the browser, so nothing is known until it has been read:
  // the game draws once, with the visitor's place in it.
  const [results, setResults] = useState<Results | null>(null);
  /** The trade on screen. */
  const [at, setAt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [next, setNext] = useState("");

  useEffect(() => {
    const all = load();
    setResults(all);
    const mine = all[day.date] ?? EMPTY;
    // Pick up at the first trade not answered; a finished day opens on its score.
    setAt(Math.min(mine.picks.length, day.puzzles.length - 1));
    setNext(untilNext());
    const tick = setInterval(() => setNext(untilNext()), 30_000);
    return () => clearInterval(tick);
  }, [day]);

  const result: DailyResult = results?.[day.date] ?? EMPTY;
  const over = isOver(day, result);
  const puzzle = day.puzzles[at]!;
  const pick = result.picks[at];
  const answered = pick != null;
  const last = at === day.puzzles.length - 1;

  function choose(option: string) {
    // Trades are answered in order, one answer each.
    if (!results || answered || at !== result.picks.length) return;
    const all = { ...results, [day.date]: answer(day, result, option) };
    setResults(all);
    save(all);
  }
  const go = (i: number) => {
    if (i >= 0 && i < day.puzzles.length && i <= result.picks.length) setAt(i);
  };

  // 1 to 6 answer; Enter or → moves on once a trade is answered; ← goes back.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key === "ArrowLeft") return go(at - 1);
      if (e.key === "ArrowRight" || (e.key === "Enter" && answered && el?.tagName !== "BUTTON" && el?.tagName !== "A")) return go(at + 1);
      const i = Number(e.key) - 1;
      if (Number.isInteger(i) && i >= 0 && i < puzzle.options.length) choose(puzzle.options[i]!);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!results) {
    return <div className="panel px-5 py-12 text-center text-sm text-[var(--muted)]">Pulling today&rsquo;s file&hellip;</div>;
  }

  const stats = tally(results, leagueDay());
  const score = scoreOf(result);

  async function share() {
    const text = shareText(day, result);
    try {
      if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) await navigator.share({ text });
      else await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      /* the visitor closed the share sheet */
    }
  }

  const linkCls = "rounded px-1.5 py-0.5 underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text)]";

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px]">
          <span className="font-semibold">No. {day.n}</span>
          <span className="text-[var(--muted)]">{longDate(day.date)}</span>
        </div>
        <div className="flex items-center gap-3 text-[12.5px] text-[var(--muted)]">
          {earlier ? (
            <Link href={`/daily?d=${earlier}`} className={linkCls}>
              ← Earlier
            </Link>
          ) : (
            <span className="px-1.5 py-0.5 opacity-40">← Earlier</span>
          )}
          {later ? (
            <Link href={later === "today" ? "/daily" : `/daily?d=${later}`} className={linkCls}>
              Later →
            </Link>
          ) : (
            <span className="px-1.5 py-0.5 opacity-40">Later →</span>
          )}
        </div>
      </div>

      {!isToday && (
        <p className="mb-4 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5 text-[12.5px] text-[var(--muted)]">
          An earlier day&rsquo;s five, as the rosters stood then.{" "}
          <Link href="/daily" className="font-semibold text-[var(--accent-ink)] hover:underline">
            Go to today&rsquo;s →
          </Link>
        </p>
      )}

      {/* The day: a square per trade. Tap one you have answered to look at it again. */}
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex gap-1.5" role="list" aria-label="The day's trades">
          {day.puzzles.map((p, i) => {
            const mark = result.marks[i];
            const reachable = i <= result.picks.length;
            const tone =
              mark === true
                ? "border-[var(--tier-below_cap)] bg-[var(--tier-below_cap)] text-white"
                : mark === false
                  ? "border-[var(--tier-second_apron)] bg-[var(--tier-second_apron)] text-white"
                  : "border-[var(--border-strong)] text-[var(--muted)]";
            return (
              <button
                key={p.token}
                type="button"
                role="listitem"
                disabled={!reachable}
                onClick={() => go(i)}
                aria-current={i === at ? "step" : undefined}
                aria-label={`Trade ${i + 1}${mark === true ? ", right" : mark === false ? ", wrong" : ""}`}
                className={`tabular flex h-8 w-8 items-center justify-center rounded-[5px] border text-[12.5px] font-bold transition-transform disabled:opacity-45 ${tone} ${
                  i === at ? "scale-110 ring-2 ring-[var(--text)] ring-offset-2 ring-offset-[var(--bg)]" : ""
                }`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2.5 text-[12.5px] text-[var(--muted)]">
          <span>
            Trade {at + 1} of {day.puzzles.length}
          </span>
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em]" title="How hard this one is">
            <span aria-hidden className="flex gap-[3px]">
              {[1, 2, 3].map((k) => (
                <span key={k} className={`h-[7px] w-[7px] rounded-full ${k <= puzzle.level ? "bg-[var(--accent)]" : "bg-[var(--border-strong)] opacity-60"}`} />
              ))}
            </span>
            {LEVEL_NAME[puzzle.level]}
          </span>
        </div>
      </div>

      <div className="flex flex-col items-stretch gap-3 md:flex-row md:items-start">
        <Side side={puzzle.sides[0]} lines={lines} />
        <div className="self-center px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">for</div>
        <Side side={puzzle.sides[1]} lines={lines} />
      </div>

      <div className="panel mt-5 px-5 py-5 sm:px-7">
        <h2 className="text-[17px] font-bold leading-snug">Would the league approve it? If not, which rule stops it?</h2>
        <p className="mt-1 text-[12.5px] text-[var(--muted)]">{answered ? "Answered." : "One answer. Choose carefully."}</p>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {puzzle.options.map((o, i) => {
            const isRight = o === puzzle.answer;
            const mine = o === pick;
            const cls = !answered
              ? "border-[var(--border-strong)] hover:border-[var(--text)] hover:bg-[var(--panel-2)]"
              : isRight
                ? "border-[var(--tier-below_cap)] bg-[color-mix(in_srgb,var(--tier-below_cap)_12%,transparent)] font-semibold"
                : mine
                  ? "border-[var(--tier-second_apron)] bg-[color-mix(in_srgb,var(--tier-second_apron)_9%,transparent)] line-through"
                  : "border-[var(--border)] text-[var(--muted)]";
            return (
              <button
                key={o}
                type="button"
                disabled={answered}
                onClick={() => choose(o)}
                aria-pressed={mine}
                className={`flex items-baseline gap-2.5 rounded-md border px-3.5 py-2.5 text-left text-[13.5px] leading-snug transition-colors ${cls}`}
              >
                <span aria-hidden className="tabular shrink-0 text-[11px] text-[var(--muted)]">
                  {i + 1}
                </span>
                <span>
                  {optionLabel(o)}
                  {answered && isRight && <span className="sr-only"> (the answer)</span>}
                  {answered && mine && !isRight && <span className="sr-only"> (your answer)</span>}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {answered && <Ruling puzzle={puzzle} pick={pick} showBoardLink={isToday} />}

      {answered && !last && (
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => go(at + 1)}
            className="rounded-md bg-[var(--text)] px-5 py-2.5 text-[13.5px] font-semibold text-[var(--bg)] transition-opacity hover:opacity-85"
          >
            Trade {at + 2} of {day.puzzles.length} →
          </button>
        </div>
      )}

      {over && (
        <div className="panel mt-5 px-5 py-6 sm:px-7" aria-live="polite">
          <div className="label !text-[10px] text-[var(--accent-ink)]">The day</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="tabular text-[34px] font-bold leading-none">
              {score}
              <span className="text-[20px] text-[var(--muted)]"> / {day.puzzles.length}</span>
            </div>
            <div aria-hidden className="flex gap-1.5">
              {day.puzzles.map((p, i) => (
                <span key={p.token} className={`h-6 w-6 rounded-[4px] ${result.marks[i] ? "bg-[var(--tier-below_cap)]" : "bg-[var(--tier-second_apron)]"}`} />
              ))}
            </div>
            <div className="text-[13.5px] text-[var(--muted)]">
              {score === day.puzzles.length ? "A clean sheet." : score >= 3 ? "More right than wrong." : score === 0 ? "The fine print swept the day." : "The fine print won today."}
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-[var(--border)] pt-4">
            <button
              type="button"
              onClick={share}
              className="rounded-md bg-[var(--text)] px-4 py-2 text-[13px] font-semibold text-[var(--bg)] transition-opacity hover:opacity-85"
            >
              {copied ? "Copied" : "Share your result"}
            </button>
            {isToday && next && (
              <span className="text-[12.5px] text-[var(--muted)]">
                Five more in <span className="tabular font-semibold text-[var(--text)]">{next}</span>
              </span>
            )}
          </div>
        </div>
      )}

      {stats.played > 0 && (
        <dl className="mt-5 grid grid-cols-4 gap-2 text-center">
          {(
            [
              ["Days played", String(stats.played)],
              ["Right", `${stats.right}/${stats.asked}`],
              ["Day streak", String(stats.streak)],
              ["Clean sheets", String(stats.perfect)],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="panel px-2 py-3">
              <dd className="tabular text-[20px] font-bold leading-none">{v}</dd>
              <dt className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">{k}</dt>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
