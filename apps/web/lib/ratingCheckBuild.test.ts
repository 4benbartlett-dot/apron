import { it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_AS_OF, PLAYER_STATS_2027, SEASON_2027 } from "@apron/data";
import { AWARD_CREDIT, BASE_CONTRACTS, adjustedAv, apronValueAt, impactComponents, priorMinutesAt } from "@/lib/league";

// Scores the player ratings on what happened after them, and writes
// packages/data/src/rating-check.json. Run it after a change to a rating:
//
//   BUILD_RATING_CHECK=1 npx vitest run lib/ratingCheckBuild.test.ts
//
// For each start day, every player is rated from the stats this repo had that
// day (from git), and the rating is held to two things: his own BPM over the
// minutes since, and, with no box score in it, his team's point margin since,
// adjusted for opponents and home court. The second weights each rating by the
// minutes the player went on to play, so an injury is not charged to it.

const ROOT = join(__dirname, "..", "..", "..");
const FILE = "packages/data/src/player-stats-2027.json";
type Stat = { mp?: number; bpm?: number };
const git = (...a: string[]) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });

const mean = (v: number[], w = v.map(() => 1)) => v.reduce((t, x, i) => t + x * w[i]!, 0) / w.reduce((t, x) => t + x, 0);
const rms = (v: number[], w?: number[]) => { const m = mean(v, w); return Math.sqrt(mean(v.map((x) => (x - m) ** 2), w)); };
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const round = (x: number, n = 2) => Math.round(x * 10 ** n) / 10 ** n;

/** Points a team was better than average since `day`, from every score. */
function marginsSince(day: string): Record<string, number> {
  const games = SEASON_2027.games.filter((g) => g.homePts != null && g.awayPts != null && g.date > day);
  const r: Record<string, number> = {}; let home = 0;
  for (const g of games) { r[g.home] = 0; r[g.away] = 0; }
  const margin = (g: (typeof games)[number]) => clamp(g.homePts! - g.awayPts!, -30, 30);
  for (let k = 0; k < 200; k++) {
    home = mean(games.map((g) => margin(g) - r[g.home]! + r[g.away]!));
    for (const t of Object.keys(r)) {
      const own = games.filter((g) => g.home === t || g.away === t);
      r[t] = mean(own.map((g) => (g.home === t ? margin(g) - home + r[g.away]! : -margin(g) + home + r[g.home]!)));
    }
    const m = mean(Object.values(r));
    for (const t of Object.keys(r)) r[t]! -= m;
  }
  return r;
}

it.skipIf(!process.env.BUILD_RATING_CHECK)("score the ratings on what followed", () => {
  const live = PLAYER_STATS_2027 as unknown as Record<string, Stat>;
  const now: Record<string, Stat> = { ...live };
  const pulls = new Map<string, Record<string, Stat>>([["2026-10-19", {}]]);
  for (const h of git("log", "--reverse", "--format=%h", "--", FILE).trim().split("\n")) {
    const f = JSON.parse(git("show", `${h}:${FILE}`)) as { asOf: string; byId: Record<string, Stat> };
    pulls.set(f.asOf, f.byId);
  }
  const DAYS = ["2026-10-19", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"];
  const seen = new Set<string>();
  const roster = BASE_CONTRACTS.filter((c) => !c.deadMoney && !seen.has(c.playerId) && seen.add(c.playerId));

  /** The rating as it was worked out until Dec 30, 2026. */
  const before = (c: (typeof roster)[number]) => {
    const k = impactComponents(c), s = live[c.playerId], prior = (k.historyAv - 50) / 3.6;
    let bpm = prior;
    if (s?.mp && s.bpm != null) { const x = clamp(s.bpm, -12, 15), M = priorMinutesAt(c.playerId, x - prior); bpm = (prior * M + x * s.mp) / (M + s.mp); }
    return clamp((0.35 * k.seasonAv + 0.65 * (50 + 3.6 * bpm)) * k.ageMult + k.accoladeBonus / AWARD_CREDIT, 0, 100);
  };
  const FORMULAS = { before, after: adjustedAv, noAwards: (c: (typeof roster)[number]) => apronValueAt(c, 0), allAwards: (c: (typeof roster)[number]) => apronValueAt(c, 1) };
  type Name = keyof typeof FORMULAS;
  const blank = () => Object.fromEntries(Object.keys(FORMULAS).map((k) => [k, [] as number[]])) as Record<Name, number[]>;
  const player = blank(), team = blank(), awardBias = blank();
  let winners = 0;

  for (const day of DAYS) {
    for (const id of Object.keys(live)) delete live[id];
    Object.assign(live, pulls.get(day)!);
    const margin = marginsSince(day);
    for (const [name, rate] of Object.entries(FORMULAS) as [Name, (c: (typeof roster)[number]) => number][]) {
      const off: number[] = [], w: number[] = [], bonus: number[] = [], sum: Record<string, number> = {}, mins: Record<string, number> = {};
      for (const c of roster) {
        const a = live[c.playerId], b = now[c.playerId];
        const mp = (b?.mp ?? 0) - (a?.mp ?? 0);
        if (mp <= 0 || b?.bpm == null) continue;
        const pts = (rate(c) - 50) * 0.268;
        sum[c.teamId] = (sum[c.teamId] ?? 0) + mp * pts; mins[c.teamId] = (mins[c.teamId] ?? 0) + mp;
        if (mp < 150) continue;
        off.push(clamp((b.bpm * b.mp! - (a?.bpm ?? 0) * (a?.mp ?? 0)) / mp, -12, 15) - pts); w.push(mp); bonus.push(impactComponents(c).accoladeBonus / AWARD_CREDIT);
      }
      player[name].push(rms(off, w));
      team[name].push(rms(Object.keys(margin).map((t) => margin[t]! - (5 * sum[t]!) / mins[t]!)));
      const all = mean(off, w), high = off.map((_, i) => i).filter((i) => bonus[i]! >= 7);
      awardBias[name].push(mean(high.map((i) => off[i]! - all), high.map((i) => w[i]!)));
      winners = Math.max(winners, high.length);
    }
  }
  for (const id of Object.keys(live)) delete live[id];
  Object.assign(live, now);
  const line = (v: Record<Name, number[]>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(mean(x))]));
  const out = {
    source: "Player ratings on six days of 2026-27 against what followed (apps/web/lib/ratingCheckBuild.test.ts)",
    through: DATA_AS_OF, from: DAYS, awardCredit: AWARD_CREDIT,
    note: "Averages over the start days. player: BPM a rating was off by, over the minutes since, weighted by them. team: points a game its players' ratings missed its margin by. awardWinners: how much better (+) or worse (-) than their ratings the players with the most award credit did, in BPM.",
    player: line(player), team: line(team), awardWinners: { players: winners, ...line(awardBias) },
    byDay: DAYS.map((day, i) => ({ day, team: { before: round(team.before[i]!), after: round(team.after[i]!) }, player: { before: round(player.before[i]!), after: round(player.after[i]!) } })),
  };
  writeFileSync(join(ROOT, "packages/data/src/rating-check.json"), JSON.stringify(out, null, 2) + "\n");
  console.log(JSON.stringify(out, null, 1));
  expect(out.team.after).toBeLessThan(out.team.before!);
}, 120_000);
