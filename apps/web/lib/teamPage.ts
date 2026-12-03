import { LEAGUE_RULINGS, SEASON_2027, TRANSACTIONS, transactionIso, type ScheduledGame, type Transaction } from "@apron/data";

/** What the team page reads off the season and the feed: a team's results in
 * order, its last filing, and whether the league office is watching it.
 * Pure functions of the data, so the page and its test read the same thing. */

export type GameResult = "W" | "L";

/** A team's finished games, oldest first. A game with no score hasn't been played. */
export function resultsOf(team: string, games: ScheduledGame[] = SEASON_2027.games): GameResult[] {
  const out: GameResult[] = [];
  for (const g of games) {
    if (g.homePts == null || g.awayPts == null) continue;
    if (g.home !== team && g.away !== team) continue;
    const won = g.home === team ? g.homePts > g.awayPts : g.awayPts > g.homePts;
    out.push(won ? "W" : "L");
  }
  return out;
}

export interface TeamForm {
  /** The last `n` results, oldest first. */
  last: GameResult[];
  /** The run the results end on; null before a team has played. */
  streak: { kind: GameResult; n: number } | null;
}

export function teamForm(team: string, n = 10, games: ScheduledGame[] = SEASON_2027.games): TeamForm {
  const all = resultsOf(team, games);
  const kind = all[all.length - 1];
  if (!kind) return { last: [], streak: null };
  let run = 0;
  for (let i = all.length - 1; i >= 0 && all[i] === kind; i--) run++;
  return { last: all.slice(-n), streak: { kind, n: run } };
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

export interface LastFiling {
  row: Transaction;
  iso: string;
  /** Days from the filing to `asOf`. */
  days: number;
}

/** The newest feed row that names the team, on or before `asOf`. The feed
 * writes a team as "Utah Jazz (UTA)"; the tricode in brackets is the match. */
export function lastFiling(team: string, asOf: string, rows: Transaction[] = TRANSACTIONS): LastFiling | null {
  const tag = `(${team})`;
  for (const row of rows) {
    if (!row.detail.includes(tag)) continue;
    const iso = transactionIso(row.date);
    if (!iso || iso > asOf) continue;
    return { row, iso, days: daysBetween(iso, asOf) };
  }
  return null;
}

export interface Monitoring {
  /** Which year of the program `date` falls in, counting from one. */
  year: number;
  of: number;
  /** The day of the ruling that set it. */
  since: string;
  text: string;
}

/** A league-office monitoring program a ruling put the team under, if `date`
 * falls inside it. Null before the ruling and once its years have run. */
export function monitoringOn(team: string, date: string): Monitoring | null {
  for (const r of LEAGUE_RULINGS) {
    for (const p of r.penalties) {
      if (p.kind !== "monitoring" || p.team !== team) continue;
      const year = Math.floor((Date.parse(date) - Date.parse(r.date)) / (365.25 * DAY_MS)) + 1;
      if (year >= 1 && year <= p.years) return { year, of: p.years, since: r.date, text: p.text };
    }
  }
  return null;
}
