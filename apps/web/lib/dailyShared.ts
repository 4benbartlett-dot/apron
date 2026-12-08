import { provision } from "./provisions";
import type { DailyPuzzle } from "@apron/data";

/*
 * What the daily puzzle's page needs, and nothing from the league: the page
 * reads stored puzzles, so it does not load the rosters or the engine.
 */

/** The first puzzle's date. Puzzle numbers count from it. */
export const DAILY_LAUNCH = "2026-12-08";
export const LEGAL = "legal";
/** Guesses a player gets. */
export const MAX_GUESSES = 3;

export const puzzleNumber = (date: string) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${DAILY_LAUNCH}T00:00:00Z`)) / 864e5) + 1;

/** Every answer a puzzle can have, with the name a player sees. */
export function optionLabel(id: string): string {
  return id === LEGAL ? "Nothing. It's legal." : (provision(id)?.name ?? id);
}

/** The league's day: the date in New York, where the league office is. A
 * puzzle turns over at midnight Eastern for everyone. */
export function leagueDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The puzzle for a day: that day's, or the newest one before it when the
 * day's has not been made yet. */
export function puzzleFor(puzzles: readonly DailyPuzzle[], day: string): DailyPuzzle | undefined {
  const upTo = puzzles.filter((p) => p.date <= day);
  return upTo.find((p) => p.date === day) ?? upTo.at(-1) ?? puzzles[0];
}

export interface DailyResult {
  /** The answers tried, in order. */
  guesses: string[];
  solved: boolean;
}
export const isOver = (r: DailyResult | undefined) => !!r && (r.solved || r.guesses.length >= MAX_GUESSES);

/** What gets copied to share a result: the number, the score, a square per guess, the address. */
export function shareText(p: DailyPuzzle, r: DailyResult): string {
  const squares = r.guesses.map((g) => (g === p.answer ? "🟩" : "🟥")).join("");
  const score = r.solved ? `${r.guesses.length}/${MAX_GUESSES}` : `X/${MAX_GUESSES}`;
  // The address names the day, so a friend opens the same trade, and the
  // card a link unfurls into is that day's and not a cached one.
  return `Over the Apron Daily No. ${p.n}  ${score}\n${squares}\nhttps://overtheapron.com/daily?d=${p.date}`;
}

/** Played, won, the current run and the longest, from every result on file. */
export function streaks(results: Record<string, DailyResult>, today: string) {
  const days = Object.keys(results).filter((d) => isOver(results[d])).sort();
  const won = days.filter((d) => results[d]!.solved);
  const prev = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  let best = 0;
  let run = 0;
  let last = "";
  for (const d of won) {
    run = last && prev(d) === last ? run + 1 : 1;
    best = Math.max(best, run);
    last = d;
  }
  // The current run counts only if it reaches today or yesterday.
  const current = last === today || last === prev(today) ? run : 0;
  return { played: days.length, won: won.length, current, best };
}

/** Hours and minutes until the day turns over in New York: "9h 14m". */
export function untilNext(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const h = Number(parts.find((x) => x.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((x) => x.type === "minute")?.value ?? 0);
  const left = 24 * 60 - (h * 60 + m);
  return `${Math.floor(left / 60)}h ${String(left % 60).padStart(2, "0")}m`;
}

export const LEVEL_NAME: Record<number, string> = { 1: "Warm-up", 2: "Standard", 3: "Hard" };
