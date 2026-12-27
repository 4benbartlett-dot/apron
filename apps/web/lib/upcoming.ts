import { EXTENSION_ELIGIBLE, TRANSACTIONS, UPCOMING_DEADLINES, DATA_AS_OF, type DeadlineRow } from "@apron/data";
import { veteranExtensionOpenOn, type Contract } from "@apron/cba-engine";
import { BASE_CONTRACTS, CALENDAR, EXTENDED_THIS_YEAR, YEAR, normName, positionOf, spotracKey } from "@/lib/league";

/** "10/15/2026" → "2026-10-15". */
export const mdyIso = (mdy: string) => {
  const [m, d, y] = mdy.split("/");
  return y && m && d ? `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : mdy;
};

/** Who is on a roster today, by name. The tracker's team is the one he was on
 * the day the page was pulled; the sheet's is the one he is on. */
const ON_A_ROSTER = new Map(BASE_CONTRACTS.filter((c) => !c.deadMoney).map((c) => [normName(c.playerName), c]));

/** Options the feed shows decided: "Declined 2027 Player Option", "exercised
 * $9.98 million Team Option for 2027-28". Keyed by player and season. */
const DECIDED = new Set(
  TRANSACTIONS.flatMap((t) => {
    if (!/exercised|declined/i.test(t.detail)) return [];
    const start = (t.detail.match(/Option for (\d{4})-\d{2}/i) ?? t.detail.match(/(\d{4}) (?:Player|Team|Club|Mutual) Option/i))?.[1];
    return start ? [`${spotracKey(t.player)}|${start}`] : [];
  }),
);

/** Whose newest feed row is a release. */
const RELEASED = (() => {
  const newest = new Map<string, string>();
  for (const t of TRANSACTIONS) if (!newest.has(spotracKey(t.player))) newest.set(spotracKey(t.player), t.type);
  return new Set([...newest].filter(([, type]) => type === "Release").map(([k]) => k));
})();

export type UpcomingDecision = DeadlineRow & { on: string };

/** Option, guarantee and qualifying-offer dates still ahead, for players on a
 * roster, each with the team he is on now. The sheet does not carry every
 * two-way player, so one it has no row for keeps the tracker's team, unless
 * the feed's last word on him is a release. */
export function upcomingDecisions(): UpcomingDecision[] {
  return UPCOMING_DEADLINES.flatMap((r) => {
    const c = ON_A_ROSTER.get(spotracKey(r.player));
    const on = mdyIso(r.date);
    if (r.kind === "EXTENSION ELIGIBLE" || on < DATA_AS_OF) return [];
    if (!c && (!/two-way/i.test(r.note) || RELEASED.has(spotracKey(r.player)))) return [];
    if (/CLUB|PLAYER/.test(r.kind) && DECIDED.has(`${spotracKey(r.player)}|${r.season?.slice(0, 4)}`)) return [];
    return [{ ...r, team: c?.teamId ?? r.team, on }];
  }).sort((a, b) => a.on.localeCompare(b.on) || a.player.localeCompare(b.player));
}

export interface ExtensionWindow { player: string; team: string; pos: string; opens: string; now: boolean }

/** Seasons the tracker says are an option. The sheet has most of next
 * summer's down as plain seasons. */
const OPTION_SEASONS = new Set(UPCOMING_DEADLINES.filter((r) => /CLUB|PLAYER/.test(r.kind)).map((r) => `${spotracKey(r.player)}|${r.season}`));

/** The first season an extension signed now could cover: the one after his
 * contract, or the option at the end of it, which can be turned down as part
 * of the extension (Art. VII §7(a)(2)(iii)). */
function firstNewSeason(c: Contract): string {
  const years = c.years.filter((y) => y.salary > 0).sort((a, b) => a.leagueYear.localeCompare(b.leagueYear));
  const last = years.at(-1);
  const option = !!last && last.leagueYear > YEAR && (/option/.test(last.guarantee) || OPTION_SEASONS.has(`${normName(c.playerName)}|${last.leagueYear}`));
  const start = Number((last?.leagueYear ?? YEAR).slice(0, 4)) + (option ? 0 : 1);
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * The day each player can next be extended. The tracker gives the anniversary
 * his contract has to reach. During the season an extension also has to start
 * next season (Art. VII §7(a)(1)), or it waits for the offseason, and a
 * player extended since July is off the list: his new contract starts the
 * count again.
 */
export function extensionWindows(): ExtensionWindow[] {
  const nextJuly = `${Number(YEAR.slice(0, 4)) + 1}-07-01`;
  return EXTENSION_ELIGIBLE.flatMap((r) => {
    const k = spotracKey(r.player);
    const c = ON_A_ROSTER.get(k);
    if (!c || c.twoWay || EXTENDED_THIS_YEAR.has(k)) return [];
    let opens = mdyIso(r.date) > DATA_AS_OF ? mdyIso(r.date) : DATA_AS_OF;
    if (opens < nextJuly && !veteranExtensionOpenOn(opens, firstNewSeason(c), CALENDAR).open) opens = nextJuly;
    return [{ player: c.playerName, team: c.teamId, pos: positionOf(c.playerId) ?? "", opens, now: opens === DATA_AS_OF }];
  }).sort((a, b) => a.opens.localeCompare(b.opens) || a.player.localeCompare(b.player));
}
