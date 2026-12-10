import { provision } from "./provisions";
import type { DailyDay, DailyPuzzle } from "@apron/data";

/*
 * What the daily puzzle's page needs, and nothing from the league: the page
 * reads stored puzzles, so it does not load the rosters or the engine.
 */

/** The first day's date. Day numbers count from it. */
export const DAILY_LAUNCH = "2026-12-08";
export const LEGAL = "legal";
/** Trades in a day. One answer each. */
export const TRADES_PER_DAY = 5;

export const puzzleNumber = (date: string) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${DAILY_LAUNCH}T00:00:00Z`)) / 864e5) + 1;

/** Every answer a puzzle can have, with the name a player sees. */
export function optionLabel(id: string): string {
  return id === LEGAL ? "Nothing. It's legal." : (provision(id)?.name ?? id);
}

/** The league's day: the date in New York, where the league office is. The
 * Daily turns over at midnight Eastern for everyone. */
export function leagueDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The day to show: that date's, or the newest one before it when the date's
 * has not been made yet. */
export function dayFor(days: readonly DailyDay[], date: string): DailyDay | undefined {
  const upTo = days.filter((d) => d.date <= date);
  return upTo.find((d) => d.date === date) ?? upTo.at(-1) ?? days[0];
}

/** What a visitor did with a day: the answer given to each trade, in order,
 * and whether each was right. Kept in the browser, by date. */
export interface DailyResult {
  picks: string[];
  marks: boolean[];
}
export const EMPTY: DailyResult = { picks: [], marks: [] };
export const isOver = (day: DailyDay, r: DailyResult | undefined) => !!r && r.picks.length >= day.puzzles.length;
export const scoreOf = (r: DailyResult) => r.marks.filter(Boolean).length;

/** The result with one more answer on it. */
export function answer(day: DailyDay, r: DailyResult, pick: string): DailyResult {
  const p: DailyPuzzle | undefined = day.puzzles[r.picks.length];
  if (!p) return r;
  return { picks: [...r.picks, pick], marks: [...r.marks, pick === p.answer] };
}

/**
 * A result as stored, made safe to use. For its first day the Daily was one
 * trade with three guesses, saved as { guesses, solved }. That day is five
 * trades now and the old result does not say which it answered, so it reads
 * as a day not played yet.
 */
export function readResult(raw: unknown): DailyResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { picks?: unknown; marks?: unknown };
  const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((v) => typeof v === "string");
  if (!strings(r.picks) || !Array.isArray(r.marks) || r.marks.length !== r.picks.length) return null;
  const n = Math.min(r.picks.length, TRADES_PER_DAY);
  return { picks: r.picks.slice(0, n), marks: r.marks.slice(0, n).map((m) => m === true) };
}

/** What gets copied to share a day: its number, the score, a square per trade, the address. */
export function shareText(day: DailyDay, r: DailyResult): string {
  const squares = day.puzzles.map((_, i) => (r.marks[i] ? "🟩" : "🟥")).join("");
  // The address names the day, so a friend opens the same trades, and the
  // card a link unfurls into is that day's and not a cached one.
  return `Over the Apron Daily No. ${day.n}  ${scoreOf(r)}/${day.puzzles.length}\n${squares}\nhttps://overtheapron.com/daily?d=${day.date}`;
}

/** Days finished, trades right of trades answered, the current run of days
 * finished in a row, and days with every trade right. */
export function tally(results: Record<string, DailyResult>, today: string) {
  const done = (d: string) => results[d]!.picks.length >= TRADES_PER_DAY;
  const days = Object.keys(results).filter(done).sort();
  const right = days.reduce((s, d) => s + scoreOf(results[d]!), 0);
  const asked = days.reduce((s, d) => s + results[d]!.picks.length, 0);
  const prev = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  let run = 0;
  let last = "";
  for (const d of days) {
    run = last && prev(d) === last ? run + 1 : 1;
    last = d;
  }
  // The run is live only if it reaches today or yesterday.
  const streak = last === today || last === prev(today) ? run : 0;
  const perfect = days.filter((d) => results[d]!.marks.every(Boolean)).length;
  return { played: days.length, right, asked, streak, perfect };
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
