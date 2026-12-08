import { capSheet } from "@apron/cba-engine";
import { BASE_CONTRACTS, C, PICK_YEARS, TEAM_IDS, currentSalary, hardCapDetailFor, hardCapOrdinal, leagueData, teamMeta, teamNickname, tpeLedger } from "./league";
import { provision, provisionForCheck } from "./provisions";
import { ruleOnBaseTrade, whyNotHeld, type BaseRuling } from "./verdict";
import { decodeTradeParam, encodeTradeParam } from "./trade-share";
import { LEGAL, puzzleNumber } from "./dailyShared";
import type { DailyPuzzle, PuzzleSide } from "@apron/data";

/*
 * THE DAILY: one trade a day, and the question the board answers. Is it
 * legal, and if not, which rule stops it?
 *
 * Every puzzle is a real trade between two real rosters, ruled on by
 * ruleOnBaseTrade: the same assembly the board, the share card and the admin
 * desk use. A trade becomes a puzzle only if exactly one thing blocks it (or
 * nothing does), so there is one right answer and it is the board's.
 *
 * Nothing here is written by hand. The day picks a kind of puzzle, a seeded
 * search looks for a trade of that kind in the current data, and the ruling
 * supplies the answer, the reason in the board's words, and the citation.
 * The puzzles are generated ahead and stored (daily-puzzles.json) so that
 * everyone gets the same one, and dailyPuzzle.test.ts re-rules every stored
 * puzzle that has not been played yet against the data as it is now.
 */

export { DAILY_LAUNCH, LEGAL, puzzleNumber, optionLabel } from "./dailyShared";
export type { DailyPuzzle, PuzzleAsset, PuzzleSide } from "@apron/data";

/* ------------------------------- helpers ------------------------------- */

const M = (n: number) => `$${(Math.abs(n) / 1e6).toFixed(1)}M`;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => isoDay(new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5));

/** A small seeded generator (mulberry32), so a date always makes the same puzzle from the same data. */
function rngFor(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const pick = <T,>(rng: Rng, xs: readonly T[]): T | undefined => (xs.length ? xs[Math.floor(rng() * xs.length)] : undefined);
function shuffled<T>(rng: Rng, xs: readonly T[]): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/* --------------------------- saying a team's name --------------------------- */
//
// The engine writes a team as its code ("DEN would finish over ..."). A
// puzzle is read by people who may not know the codes, so a code becomes the
// team's city, which takes the same singular verb the engine's sentence was
// written with. Los Angeles is two teams, so those two go by nickname, and
// the verbs after them are made plural.

const cityOf = (id: string) => teamMeta(id).name.replace(new RegExp(`\\s*${teamNickname(id)}$`), "").trim();
const CODE = new RegExp(`\\b(${TEAM_IDS.join("|")})\\b`, "g");
const PLURAL: [RegExp, string][] = [
  [/ sends /g, " send "],
  [/ takes back more than it sends/g, " take back more than they send"],
  [/ takes back /g, " take back "],
  [/ absorbs /g, " absorb "],
  [/ stays /g, " stay "],
  [/ is hard-capped/g, " are hard-capped"],
  [/ within its /g, " within their "],
  [/hard-caps it /g, "hard-caps them "],
  [/would put it at/g, "would put them at"],
  [/would leave it /g, "would leave them "],
];
export function spellOut(text: string): string {
  return text
    .split(/(?<=[.;])\s+/)
    .map((sentence) => {
      let la = false;
      let out = sentence.replace(CODE, (code: string, _c: string, at: number) => {
        if (code !== "LAL" && code !== "LAC") return cityOf(code);
        la = true;
        return `${at === 0 ? "The" : "the"} ${teamNickname(code)}`;
      });
      if (la) for (const [re, to] of PLURAL) out = out.replace(re, to);
      return out;
    })
    .join(" ");
}

type Contract = (typeof BASE_CONTRACTS)[number];
type Leg = { playerId: string; from: string; to: string };
type PickLeg = { id: string; from: string; to: string };
interface Candidate {
  teams: [string, string];
  players: Leg[];
  picks: PickLeg[];
}

/* ------------------------------ the ruling ------------------------------ */

interface Judged {
  answer: string;
  reason: string;
  citation: string;
  /** The team the block is about, when the ruling names one. */
  team?: string;
  ruling: BaseRuling;
}
type Block = Omit<Judged, "ruling">;

/** One answer, or null when the trade has two things wrong with it or one the rules index has no entry for. */
export function judge(c: Candidate, date: string): Judged | null {
  const r = ruleOnBaseTrade({ teams: c.teams, players: c.players, picks: c.picks, date });
  if (r.unheldPicks.length) return null;
  const blocks: Block[] = [];
  for (const v of r.verdict.violations) {
    const p = provisionForCheck(v);
    if (!p) return null;
    blocks.push({ answer: p.id, reason: v.reason, citation: v.citation, team: v.teamId });
  }
  for (const f of r.stepien) blocks.push({ answer: "stepien", reason: f.message, citation: provision("stepien")!.cite, team: f.team });
  for (const h of r.hardCaps) {
    // The engine raises its own block when this trade is what triggers the
    // cap. A cap a real move already set is the same rule, said once.
    if (blocks.some((b) => b.answer === "hard-cap" && b.team === h.team)) continue;
    const over = h.postTradeSalary - h.detail.line;
    blocks.push({
      answer: "hard-cap",
      reason: `${h.team} is hard-capped at the ${hardCapOrdinal(h.detail.line)} apron by a real move this offseason${h.detail.label ? ` (${h.detail.label})` : ""}, and this trade would leave it ${M(over)} over that line.`,
      citation: `2023 CBA ${provision("hard-cap")!.cite}`,
      team: h.team,
    });
  }
  if (!blocks.length) return r.legal ? { answer: LEGAL, reason: "", citation: "", ruling: r } : null;
  return blocks.length === 1 ? { ...blocks[0]!, reason: spellOut(blocks[0]!.reason), ruling: r } : null;
}

/* ------------------------- why a wrong guess is wrong ------------------------- */
//
// A wrong guess should teach something. For each rule a player might name,
// this says why that rule is not what stops the trade, from the same ruling:
// the engine's own sentence where it ran that check and the trade passed it,
// and otherwise the fact that makes the rule beside the point.

const FREEZE_FACT: Record<string, { cite: RegExp; none: string }> = {
  "free-agent-december-15": { cite: /§8\(d\)\(ii\)/, none: "Nobody in this trade is still inside the wait that follows signing as a free agent." },
  "re-sign-january-15": { cite: /§8\(d\)\(iii\)/, none: "Nobody in this trade re-signed for a raise big enough to carry that wait." },
  "extension-six-months": { cite: /§8\(f\)/, none: "Nobody in this trade signed an extension that freezes him." },
  "draft-pick-30-days": { cite: /§8\(d\)\(i\)/, none: "Nobody in this trade signed his first contract in the last thirty days." },
  "matched-offer-sheet": { cite: /§5\(j\)/, none: "Nobody in this trade had an offer sheet matched." },
};

function whyNotFor(option: string, c: Candidate, j: Judged, date: string): string {
  const r = j.ruling;
  if (option === LEGAL) return "It is not legal. One rule stops it.";
  // The engine ran this check and the trade passed: say so in its words.
  const passed = r.verdict.checks.filter((k) => k.ok && provisionForCheck(k)?.id === option).map((k) => spellOut(k.reason.replace(/\s*\(.*$/, "").replace(/\s+—\s+/, ": ")));
  if (option === "salary-matching") {
    const absorbed = r.verdict.checks.filter((k) => k.ok && k.ruleId === "tpe_absorption").map((k) => spellOut(k.reason.replace(/\s+—\s+.*$/, ".")));
    return [...absorbed, ...passed.map((x) => `${x.replace(/[.:]$/, "")}.`)].join(" ") || "Each team takes back no more than it is allowed.";
  }
  const players = c.players.map((p) => BASE_CONTRACTS.find((x) => x.playerId === p.playerId && !x.deadMoney)!);
  if (option === "hard-cap") {
    if (passed.length) return `${passed.join(". ")}.`;
    const parts = c.teams.map((t) => {
      const cap = hardCapDetailFor(t, Infinity);
      const post = r.verdict.teams.find((x) => x.teamId === t)?.postTradeSalary ?? 0;
      return cap ? `${cityName(t)} is capped at the ${hardCapOrdinal(cap.line)} apron and would end ${M(cap.line - post)} under it` : `${cityName(t)} has no hard cap and takes back no more than it sends`;
    });
    return `${parts.join(". ")}.`;
  }
  if (option === "second-apron-aggregation") {
    const over = c.teams.filter((t) => capSheet(leagueData(BASE_CONTRACTS), t, C).isOverSecondApron);
    if (!over.length) return "Neither team is over the second apron, before the trade or after it.";
    const solo = over.filter((t) => c.players.filter((p) => p.from === t).length < 2);
    return solo.length === over.length
      ? `${solo.map(cityName).join(" and ")} is over the second apron, but sends one player and combines nothing.`
      : "The team over the second apron does not need to combine salaries to make this one work.";
  }
  if (option === "two-month-aggregation") {
    const recent = players.filter((x) => x.noAggregate && x.aggregateFrom && x.aggregateFrom > date);
    if (!recent.length) return "Nobody in this trade was acquired by trade in the last two months.";
    return `${recent.map((x) => x.playerName).join(" and ")} came over in a trade inside the last two months, but ${recent.length > 1 ? "each is" : "he is"} not being combined with a teammate to bring back more.`;
  }
  if (option in FREEZE_FACT) {
    const f = FREEZE_FACT[option]!;
    const had = players.filter((x) => f.cite.test(x.restrictionCite ?? "") && x.tradeableFrom);
    const lapsed = had.filter((x) => x.tradeableFrom! <= date);
    if (!lapsed.length) return f.none;
    const when = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    return `${lapsed.map((x) => `${x.playerName}'s wait under that rule ended ${when(x.tradeableFrom!)}`).join(", and ")}.`;
  }
  if (option === "stepien") return c.picks.some((p) => p.id.endsWith("|1")) ? "The first-round picks in this trade still leave their team a first in every other draft." : "No first-round pick changes hands.";
  if (option === "minimum-aggregation") return "No player signed to a minimum contract this offseason is being combined with others here.";
  if (option === "poison-pill") return "Nobody in this trade has signed a rookie-scale extension that has not started yet.";
  return "That rule does not come into this trade.";
}
const cityName = (id: string) => (id === "LAL" || id === "LAC" ? `The ${teamNickname(id)}` : cityOf(id));

/** How hard the day is: a rule everyone knows, one that takes a careful read, or one most people have not heard of. */
const LEVEL: Record<string, 1 | 2 | 3> = {
  "salary-matching": 1,
  "free-agent-december-15": 1,
  "hard-cap": 2,
  "two-month-aggregation": 2,
  "re-sign-january-15": 2,
  "extension-six-months": 2,
  [LEGAL]: 2,
};

/* ------------------------------ the search ------------------------------ */

interface Pool {
  date: string;
  byTeam: Map<string, Contract[]>;
  /** Tradeable today: no freeze still running on `date`, no veto. */
  open: (c: Contract) => boolean;
  salary: (c: Contract) => number;
}

function poolFor(date: string): Pool {
  const salary = (c: Contract) => currentSalary(c);
  const active = BASE_CONTRACTS.filter((c) => !c.deadMoney && !c.twoWay && salary(c) > 0 && !c.vetoReason && !/^10-day/.test(c.restriction ?? ""));
  const byTeam = new Map<string, Contract[]>();
  for (const c of active) byTeam.set(c.teamId, [...(byTeam.get(c.teamId) ?? []), c]);
  for (const list of byTeam.values()) list.sort((a, b) => salary(b) - salary(a));
  const frozen = (c: Contract) => !!c.restriction && (!c.tradeableFrom || c.tradeableFrom > date);
  const aggregating = (c: Contract) => !!c.noAggregate && !!c.aggregateFrom && c.aggregateFrom > date;
  return { date, byTeam, salary, open: (c) => !frozen(c) && !aggregating(c) };
}

/** A player on another team who makes about the same money. */
function near(pool: Pool, rng: Rng, a: Contract, lo: number, hi: number, also: (c: Contract) => boolean = () => true): Contract | undefined {
  const sa = pool.salary(a);
  const out: Contract[] = [];
  for (const [team, list] of pool.byTeam) {
    if (team === a.teamId) continue;
    for (const b of list) {
      const r = pool.salary(b) / sa;
      if (r >= lo && r <= hi && pool.open(b) && also(b)) out.push(b);
    }
  }
  return pick(rng, out);
}
const swap = (a: Contract, b: Contract): Candidate => ({
  teams: [a.teamId, b.teamId],
  players: [
    { playerId: a.playerId, from: a.teamId, to: b.teamId },
    { playerId: b.playerId, from: b.teamId, to: a.teamId },
  ],
  picks: [],
});
/** Well-known players make a better puzzle: a random one from the top of a list. */
const headliner = (rng: Rng, xs: Contract[], top = 7) => pick(rng, xs.slice(0, top));

export type PuzzleKind = "freeze" | "matching" | "hard_cap" | "two_month" | "second_apron" | "stepien" | "legal";
const KINDS: PuzzleKind[] = ["freeze", "matching", "hard_cap", "legal", "two_month", "freeze", "second_apron", "stepien", "matching", "freeze"];

const SEARCH: Record<PuzzleKind, (pool: Pool, rng: Rng) => Candidate | undefined> = {
  // A player still inside a freeze, for one who makes the same money. Which
  // freeze is chosen first, so the common one (Dec. 15) does not crowd out
  // the others.
  freeze(pool, rng) {
    const frozen = [...pool.byTeam.values()].flat().filter((c) => c.restriction && c.tradeableFrom && c.tradeableFrom > pool.date);
    const byCite = new Map<string, Contract[]>();
    for (const c of frozen) byCite.set(c.restrictionCite ?? "", [...(byCite.get(c.restrictionCite ?? "") ?? []), c]);
    const group = pick(rng, [...byCite.values()]);
    const f = group && headliner(rng, group.sort((a, b) => pool.salary(b) - pool.salary(a)), 12);
    const p = f && near(pool, rng, f, 0.93, 1.07);
    return f && p ? swap(f, p) : undefined;
  },
  // A team over the cap taking back much more than it sends.
  matching(pool, rng) {
    const x = pick(rng, TEAM_IDS)!;
    const small = pick(rng, (pool.byTeam.get(x) ?? []).filter(pool.open).slice(3));
    const big = small && near(pool, rng, small, 1.6, 4);
    return small && big ? swap(small, big) : undefined;
  },
  // A swap that matches, and leaves a hard-capped team over its line.
  hard_cap(pool, rng) {
    const capped = shuffled(rng, TEAM_IDS.filter((t) => hardCapDetailFor(t, Infinity)));
    for (const t of capped.slice(0, 6)) {
      const b = headliner(rng, (pool.byTeam.get(t) ?? []).filter(pool.open), 8);
      const a = b && near(pool, rng, b, 1.04, 1.24);
      if (a && b) return swap(b, a);
    }
    return undefined;
  },
  // A player acquired in the last two months, packaged with a teammate.
  two_month(pool, rng) {
    const recent = [...pool.byTeam.values()].flat().filter((c) => c.noAggregate && c.aggregateFrom && c.aggregateFrom > pool.date && !(c.restriction && c.tradeableFrom && c.tradeableFrom > pool.date));
    const f = pick(rng, recent);
    const mate = f && pick(rng, (pool.byTeam.get(f.teamId) ?? []).filter((c) => c.playerId !== f.playerId && pool.open(c)));
    if (!f || !mate) return undefined;
    const sum = pool.salary(f) + pool.salary(mate);
    const target = near(pool, rng, { ...f, years: [{ leagueYear: C.leagueYear, salary: sum, guarantee: "full" }] } as Contract, 0.94, 1.06, (c) => pool.salary(c) > Math.max(pool.salary(f), pool.salary(mate)) * 1.25);
    return target
      ? {
          teams: [f.teamId, target.teamId],
          players: [
            { playerId: f.playerId, from: f.teamId, to: target.teamId },
            { playerId: mate.playerId, from: f.teamId, to: target.teamId },
            { playerId: target.playerId, from: target.teamId, to: f.teamId },
          ],
          picks: [],
        }
      : undefined;
  },
  // A team over the second apron sending two players for one.
  second_apron(pool, rng) {
    const data = leagueData(BASE_CONTRACTS);
    const over = TEAM_IDS.filter((t) => capSheet(data, t, C).isOverSecondApron);
    const x = pick(rng, over);
    const [a, b] = x ? shuffled(rng, (pool.byTeam.get(x) ?? []).filter(pool.open)).slice(0, 2) : [];
    if (!a || !b) return undefined;
    const sum = pool.salary(a) + pool.salary(b);
    const target = near(pool, rng, { ...a, years: [{ leagueYear: C.leagueYear, salary: sum, guarantee: "full" }] } as Contract, 0.8, 1.0, (c) => pool.salary(c) > Math.max(pool.salary(a), pool.salary(b)));
    return target
      ? {
          teams: [x!, target.teamId],
          players: [
            { playerId: a.playerId, from: x!, to: target.teamId },
            { playerId: b.playerId, from: x!, to: target.teamId },
            { playerId: target.playerId, from: target.teamId, to: x! },
          ],
          picks: [],
        }
      : undefined;
  },
  // An even swap, with one team adding its first-round picks in back-to-back drafts.
  stepien(pool, rng) {
    const x = pick(rng, TEAM_IDS)!;
    const a = headliner(rng, (pool.byTeam.get(x) ?? []).filter(pool.open), 6);
    const b = a && near(pool, rng, a, 0.97, 1.03);
    if (!a || !b) return undefined;
    const years = PICK_YEARS.filter((y) => (PICK_YEARS as readonly number[]).includes(y + 1) && !whyNotHeld(`${x}|${y}|1`, x) && !whyNotHeld(`${x}|${y + 1}|1`, x));
    const y = pick(rng, years);
    if (y == null) return undefined;
    return { ...swap(a, b), picks: [y, y + 1].map((yr) => ({ id: `${x}|${yr}|1`, from: x, to: b.teamId })) };
  },
  // Nothing wrong with it, though the money is far enough apart to look wrong.
  legal(pool, rng) {
    const x = pick(rng, TEAM_IDS)!;
    const a = headliner(rng, (pool.byTeam.get(x) ?? []).filter(pool.open), 9);
    const b = a && near(pool, rng, a, rng() < 0.5 ? 1.08 : 0.78, rng() < 0.5 ? 1.22 : 0.93);
    return a && b ? swap(a, b) : undefined;
  },
};

/** What each kind of search is looking for. A find that turns out to be a different puzzle is thrown back. */
const WANTED: Record<PuzzleKind, (answer: string) => boolean> = {
  freeze: (a) => provision(a)?.group === "When a player can be traded",
  matching: (a) => a === "salary-matching",
  hard_cap: (a) => a === "hard-cap",
  two_month: (a) => a === "two-month-aggregation",
  second_apron: (a) => a === "second-apron-aggregation",
  stepien: (a) => a === "stepien",
  legal: (a) => a === LEGAL,
};

/* ------------------------------ the puzzle ------------------------------ */

/** The rules a guess can name: every one that blocks a trade outright. */
const CHOICES = ["salary-matching", "hard-cap", "second-apron-aggregation", "two-month-aggregation", "minimum-aggregation", "poison-pill", "stepien", "free-agent-december-15", "re-sign-january-15", "extension-six-months", "draft-pick-30-days", "matched-offer-sheet"];
/** The rules most easily mistaken for each other. */
const LOOKALIKES: string[][] = [
  ["free-agent-december-15", "re-sign-january-15", "extension-six-months", "draft-pick-30-days", "matched-offer-sheet", "two-month-aggregation"],
  ["salary-matching", "hard-cap", "second-apron-aggregation", "two-month-aggregation", "minimum-aggregation"],
  ["stepien", "poison-pill", "hard-cap", "salary-matching"],
];

function optionsFor(answer: string, rng: Rng): string[] {
  const family = LOOKALIKES.find((g) => g.includes(answer)) ?? [];
  const close = shuffled(rng, family.filter((id) => id !== answer)).slice(0, 3);
  const rest = shuffled(rng, CHOICES.filter((id) => id !== answer && !close.includes(id)));
  const want = answer === LEGAL ? 5 : 4;
  const others = [...close, ...rest].slice(0, want);
  return [...shuffled(rng, answer === LEGAL ? others : [answer, ...others]), LEGAL];
}

/** What the sheet says about how a player got where he is, without saying what follows from it. */
function noteFor(c: Contract, date: string): string | undefined {
  if (c.noAggregate && c.aggregateFrom && c.aggregateFrom > date) {
    // The two-month window runs from the trade.
    const d = new Date(`${c.aggregateFrom}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 2);
    return `acquired by trade ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
  }
  const r = c.restriction;
  if (!r) return undefined;
  // "signed as a free agent Nov. 23, so he waits for …" → the fact, not the consequence.
  const fact = r.split(/, so |; |, which /)[0]!.trim();
  return /^(signed|re-signed|extended)/i.test(fact) ? fact : undefined;
}

function sideFor(team: string, c: Candidate, date: string, r: BaseRuling): PuzzleSide {
  const s = capSheet(leagueData(BASE_CONTRACTS), team, C);
  const position = !s.isOverCap
    ? `${M(s.capRoom)} under the salary cap`
    : s.isOverSecondApron
      ? `${M(s.spaceBelowSecondApron)} over the second apron`
      : s.isOverFirstApron
        ? `${M(s.spaceBelowFirstApron)} over the first apron, ${M(s.spaceBelowSecondApron)} under the second`
        : `Over the cap, ${M(s.spaceBelowFirstApron)} under the first apron`;
  const cap = hardCapDetailFor(team, Infinity);
  const players = c.players
    .filter((p) => p.from === team)
    .map((p) => BASE_CONTRACTS.find((x) => x.playerId === p.playerId && !x.deadMoney)!)
    .sort((a, b) => currentSalary(b) - currentSalary(a))
    .map((x) => ({ name: x.playerName, salary: currentSalary(x), note: noteFor(x, date) }));
  const picks = c.picks.filter((p) => p.from === team).map((p) => {
    const [origin, year, round] = p.id.split("|");
    return { name: `${origin === team ? "Its own" : `${teamMeta(origin!).name}'`} ${year} ${round === "1" ? "first" : "second"}-round pick` };
  });
  return {
    team,
    teamName: teamMeta(team).name,
    payroll: s.apronSalary,
    position,
    hardCap: cap ? `Hard-capped at the ${hardCapOrdinal(cap.line)} apron` : null,
    after: s.apronSalary + ((r.verdict.teams.find((x) => x.teamId === team)?.postTradeSalary ?? 0) - (r.verdict.teams.find((x) => x.teamId === team)?.preTradeSalary ?? 0)),
    exceptions: (tpeLedger([])[team] ?? []).filter((x) => x.expires == null || x.expires >= date).map((x) => x.amount).sort((a, b) => b - a).slice(0, 3),
    sends: [...players, ...picks],
  };
}

const GROUP_HINT: Record<string, string> = {
  Trades: "It is a rule about what a trade can contain: the money, the packaging, or the picks.",
  "Aprons and hard caps": "It is a rule about a line a team's payroll may not cross.",
  "When a player can be traded": "It is a rule about when a player can be traded at all.",
};

function hintsFor(j: Judged): string[] {
  if (j.answer === LEGAL) return ["Add up what each team sends and what it takes back.", "Nobody here is frozen, and neither team ends over a line it is capped at."];
  const out: string[] = [];
  if (j.team) out.push(`Look at the ${teamNickname(j.team)}' side of it.`);
  const g = provision(j.answer)?.group;
  if (g && GROUP_HINT[g]) out.push(GROUP_HINT[g]!);
  return out;
}

export function assemble(c: Candidate, j: Judged, date: string): DailyPuzzle {
  const options = optionsFor(j.answer, rngFor(`${date}:options`));
  return {
    date,
    n: puzzleNumber(date),
    sides: [sideFor(c.teams[0], c, date, j.ruling), sideFor(c.teams[1], c, date, j.ruling)],
    answer: j.answer,
    options,
    reason: j.reason,
    citation: j.citation,
    hints: hintsFor(j),
    whyNot: Object.fromEntries(options.filter((o) => o !== j.answer).map((o) => [o, whyNotFor(o, c, j, date)])),
    level: LEVEL[j.answer] ?? 3,
    token: encodeTradeParam(c.teams, c.players, c.picks),
  };
}

/**
 * The puzzle for a date, from the data as it stands. `recent` is the puzzles
 * of the days before, so the same answer does not come up two days running
 * and the same player does not come back within two weeks.
 */
export function buildPuzzle(date: string, recent: DailyPuzzle[] = []): DailyPuzzle | null {
  const n = puzzleNumber(date);
  // Each ten-day cycle goes through the kinds in its own order.
  const cycle = shuffled(rngFor(`cycle:${Math.floor((n - 1) / KINDS.length)}`), KINDS);
  const first = (n - 1) % KINDS.length;
  const order = [...cycle.slice(first), ...cycle.slice(0, first)];
  const yesterday = recent.at(-1)?.answer;
  const seen = new Set(recent.slice(-14).flatMap((p) => p.sides.flatMap((s) => s.sends.map((a) => a.name))));
  const pool = poolFor(date);
  const rng = rngFor(date);
  // Two passes: first hold out for a new answer and new faces, then take what there is.
  for (const strict of [true, false]) {
    for (const kind of order) {
      for (let attempt = 0; attempt < 60; attempt++) {
        const c = SEARCH[kind](pool, rng);
        if (!c) continue;
        const j = judge(c, date);
        if (!j || !WANTED[kind](j.answer)) continue;
        if (strict && j.answer === yesterday) continue;
        const puzzle = assemble(c, j, date);
        if (strict && puzzle.sides.some((s) => s.sends.some((a) => a.salary != null && seen.has(a.name)))) continue;
        return puzzle;
      }
    }
  }
  return null;
}

/** A stored puzzle still stands if the trade it describes gets the same ruling on its date today. */
export function stillStands(p: DailyPuzzle): boolean {
  const d = decodeTradeParam(p.token);
  if (!d || d.teams.length !== 2) return false;
  const c: Candidate = { teams: [d.teams[0]!, d.teams[1]!], players: d.players, picks: d.picks };
  const j = judge(c, p.date);
  if (!j || j.answer !== p.answer) return false;
  return JSON.stringify(assemble(c, j, p.date)) === JSON.stringify(p);
}

export const ALL_CHOICES = [...CHOICES, LEGAL];

/** The four lines a payroll is measured against, stored with the puzzles so the page needs no constants of its own. */
export const PUZZLE_LINES = { cap: C.salaryCap, tax: C.luxuryTaxLine, firstApron: C.firstApron, secondApron: C.secondApron };
