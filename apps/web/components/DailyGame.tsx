"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { DailyLines, DailyPuzzle, PuzzleSide } from "@apron/data";
import { DAILY_KEY } from "@/lib/storageKeys";
import { provision } from "@/lib/provisions";
import { TeamLogo } from "@/components/TeamLogo";
import { LEGAL, LEVEL_NAME, MAX_GUESSES, isOver, leagueDay, optionLabel, puzzleFor, shareText, streaks, untilNext, type DailyResult } from "@/lib/dailyShared";

/*
 * The Daily: one trade, and the board's question. Three guesses at which
 * rule stops it, or whether any does. The puzzles are stored, so this page
 * loads no rosters and no engine; the ruling was made when the puzzle was.
 */

type Results = Record<string, DailyResult>;

function load(): Results {
  try {
    const raw = JSON.parse(localStorage.getItem(DAILY_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object") return {};
    const out: Results = {};
    for (const [day, r] of Object.entries(raw as Record<string, unknown>)) {
      const g = (r as DailyResult | undefined)?.guesses;
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Array.isArray(g) && g.every((x) => typeof x === "string"))
        out[day] = { guesses: g.slice(0, MAX_GUESSES), solved: (r as DailyResult).solved === true };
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

export function DailyGame({ puzzles, lines, initialDay }: { puzzles: DailyPuzzle[]; lines: DailyLines; initialDay: string | null }) {
  // The day is the visitor's clock read in New York, so it is not known on
  // the server. Until it is, nothing is drawn: a trade must not show before
  // its day.
  const [today, setToday] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [results, setResults] = useState<Results>({});
  const [copied, setCopied] = useState(false);
  const [next, setNext] = useState("");

  useEffect(() => {
    const t = leagueDay();
    setToday(t);
    // A shared link names its day. A day that has not come is ignored.
    const asked = initialDay && initialDay <= t && puzzles.some((p) => p.date === initialDay) ? initialDay : null;
    setDay(asked ?? puzzleFor(puzzles, t)?.date ?? null);
    setResults(load());
    setNext(untilNext());
    const tick = setInterval(() => setNext(untilNext()), 30_000);
    return () => clearInterval(tick);
  }, [puzzles, initialDay]);

  const playable = useMemo(() => (today ? puzzles.filter((p) => p.date <= today) : []), [puzzles, today]);
  const puzzle = useMemo(() => (day ? puzzles.find((p) => p.date === day) : undefined), [puzzles, day]);
  const result: DailyResult = (puzzle && results[puzzle.date]) || { guesses: [], solved: false };
  const over = isOver(result);

  function guess(option: string) {
    if (!puzzle || over || result.guesses.includes(option)) return;
    const all = { ...results, [puzzle.date]: { guesses: [...result.guesses, option], solved: option === puzzle.answer } };
    setResults(all);
    save(all);
  }

  // 1 to 6 pick an answer, the way the choices are numbered.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || !puzzle) return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      const i = Number(e.key) - 1;
      if (Number.isInteger(i) && i >= 0 && i < puzzle.options.length) guess(puzzle.options[i]!);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!today || !puzzle) {
    return <div className="panel px-5 py-12 text-center text-sm text-[var(--muted)]">Pulling today&rsquo;s file&hellip;</div>;
  }

  const wrong = result.guesses.filter((g) => g !== puzzle.answer);
  const isToday = puzzle.date === today;
  const stale = !isToday && puzzle.date === playable.at(-1)?.date && !initialDay;
  const idx = playable.findIndex((p) => p.date === puzzle.date);
  const stats = streaks(results, today);
  const answered = provision(puzzle.answer);
  const legal = puzzle.answer === LEGAL;
  const left = MAX_GUESSES - result.guesses.length;

  async function share() {
    const text = shareText(puzzle!, result);
    try {
      if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) await navigator.share({ text });
      else await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      /* the visitor closed the share sheet */
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          <span className="font-semibold">No. {puzzle.n}</span>
          <span className="text-[var(--muted)]">{longDate(puzzle.date)}</span>
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]" title="How hard today's is">
            <span aria-hidden className="flex gap-[3px]">
              {[1, 2, 3].map((k) => (
                <span key={k} className={`h-[7px] w-[7px] rounded-full ${k <= puzzle.level ? "bg-[var(--accent)]" : "bg-[var(--border-strong)] opacity-60"}`} />
              ))}
            </span>
            {LEVEL_NAME[puzzle.level]}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[12.5px] text-[var(--muted)]">
          <button
            type="button"
            disabled={idx <= 0}
            onClick={() => setDay(playable[idx - 1]!.date)}
            className="rounded px-1.5 py-0.5 underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text)] disabled:no-underline disabled:opacity-40"
          >
            ← Earlier
          </button>
          <button
            type="button"
            disabled={idx < 0 || idx >= playable.length - 1}
            onClick={() => setDay(playable[idx + 1]!.date)}
            className="rounded px-1.5 py-0.5 underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text)] disabled:no-underline disabled:opacity-40"
          >
            Later →
          </button>
        </div>
      </div>

      {stale && (
        <p className="mb-4 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5 text-[12.5px] text-[var(--muted)]">
          Today&rsquo;s puzzle hasn&rsquo;t been made yet. This is the most recent one.
        </p>
      )}
      {!isToday && !stale && (
        <p className="mb-4 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5 text-[12.5px] text-[var(--muted)]">
          An earlier day&rsquo;s puzzle, as the rosters stood then.{" "}
          <button type="button" onClick={() => setDay(puzzleFor(puzzles, today)!.date)} className="font-semibold text-[var(--accent-ink)] hover:underline">
            Go to today&rsquo;s →
          </button>
        </p>
      )}

      <div className="flex flex-col items-stretch gap-3 md:flex-row md:items-start">
        <Side side={puzzle.sides[0]} lines={lines} />
        <div className="self-center px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">for</div>
        <Side side={puzzle.sides[1]} lines={lines} />
      </div>

      <div className="panel mt-5 px-5 py-5 sm:px-7">
        <h2 className="text-[17px] font-bold leading-snug">Would the league approve it? If not, which rule stops it?</h2>
        <div className="mt-1.5 flex items-center gap-2.5 text-[12.5px] text-[var(--muted)]">
          <span aria-hidden className="flex gap-1">
            {Array.from({ length: MAX_GUESSES }, (_, k) => {
              const g = result.guesses[k];
              const cls = g == null ? "border-[var(--border-strong)]" : g === puzzle.answer ? "border-[var(--tier-below_cap)] bg-[var(--tier-below_cap)]" : "border-[var(--tier-second_apron)] bg-[var(--tier-second_apron)]";
              return <span key={k} className={`h-3 w-3 rounded-[3px] border ${cls}`} />;
            })}
          </span>
          <span>
            {over ? (result.solved ? `Solved in ${result.guesses.length} of ${MAX_GUESSES}.` : "Out of guesses.") : `${left} ${left === 1 ? "guess" : "guesses"} left. One answer is right.`}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {puzzle.options.map((o, i) => {
            const tried = result.guesses.includes(o);
            const right = o === puzzle.answer;
            const shown = over && right;
            const cls = shown
              ? "border-[var(--tier-below_cap)] bg-[color-mix(in_srgb,var(--tier-below_cap)_12%,transparent)] font-semibold"
              : tried
                ? "border-[var(--border)] text-[var(--muted)] line-through opacity-70"
                : over
                  ? "border-[var(--border)] text-[var(--muted)]"
                  : "border-[var(--border-strong)] hover:border-[var(--text)] hover:bg-[var(--panel-2)]";
            return (
              <button
                key={o}
                type="button"
                disabled={over || tried}
                onClick={() => guess(o)}
                aria-pressed={tried}
                className={`flex items-baseline gap-2.5 rounded-md border px-3.5 py-2.5 text-left text-[13.5px] leading-snug transition-colors ${cls}`}
              >
                <span aria-hidden className="tabular shrink-0 text-[11px] text-[var(--muted)] no-underline">
                  {i + 1}
                </span>
                <span>
                  {optionLabel(o)}
                  {tried && !right && <span className="sr-only"> (not this)</span>}
                </span>
              </button>
            );
          })}
        </div>

        {wrong.length > 0 && (
          <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4" aria-live="polite">
            {wrong.map((g) => (
              <div key={g}>
                <div className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--tier-second_apron)]">Not {g === LEGAL ? "legal" : optionLabel(g).toLowerCase()}</div>
                <p className="mt-0.5 text-[13.5px] leading-relaxed">{puzzle.whyNot[g] ?? "That rule is not what stops it."}</p>
              </div>
            ))}
            {!over && wrong.length >= 2 && puzzle.hints[0] && (
              <p className="text-[13.5px] leading-relaxed text-[var(--muted)]">
                <span className="font-semibold text-[var(--text)]">A hint:</span> {puzzle.hints[0]}
              </p>
            )}
          </div>
        )}
      </div>

      {over && (
        <div className="panel relative mt-5 overflow-hidden px-5 py-6 sm:px-7" aria-live="polite">
          <span
            aria-hidden
            className={`stamp stamp-in absolute right-5 top-5 text-[14px] ${legal ? "text-[var(--tier-below_cap)]" : "text-[var(--tier-second_apron)]"}`}
          >
            {legal ? "Legal" : "Blocked"}
          </span>
          <div className="label !text-[10px] text-[var(--accent-ink)]">The ruling</div>
          <h2 className="mt-1 max-w-[78%] text-[19px] font-bold leading-snug">{legal ? "Nothing stops it." : (answered?.name ?? optionLabel(puzzle.answer))}</h2>
          {legal ? (
            <p className="mt-3 max-w-2xl text-[14px] leading-relaxed">
              Each team takes back salary it is allowed to take, nobody in it is inside a freeze, and neither team ends over a line it is capped at. Some
              trades that look lopsided are fine.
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

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-[var(--border)] pt-4">
            <button
              type="button"
              onClick={share}
              className="rounded-md bg-[var(--text)] px-4 py-2 text-[13px] font-semibold text-[var(--bg)] transition-opacity hover:opacity-85"
            >
              {copied ? "Copied" : "Share your result"}
            </button>
            {isToday && (
              <Link href={`/?t=${puzzle.token}`} className="text-[13px] font-semibold text-[var(--accent-ink)] hover:underline">
                Open this trade on the board →
              </Link>
            )}
            {isToday && next && (
              <span className="text-[12.5px] text-[var(--muted)]">
                Next one in <span className="tabular font-semibold text-[var(--text)]">{next}</span>
              </span>
            )}
          </div>
        </div>
      )}

      {stats.played > 0 && (
        <dl className="mt-5 grid grid-cols-4 gap-2 text-center">
          {(
            [
              ["Played", stats.played],
              ["Solved", stats.won],
              ["Streak", stats.current],
              ["Best", stats.best],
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
