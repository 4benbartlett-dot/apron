import { EXTENSION_ELIGIBLE, GUARANTEES_NOT_APPLIED, TRANSACTIONS, UPCOMING_DEADLINES, DATA_AS_OF, type DeadlineRow } from "@apron/data";
import { extensionRoutes, type Contract, type ContractYear } from "@apron/cba-engine";
import { BASE_CONTRACTS, CALENDAR, EXTENDED_THIS_YEAR, YEAR, isOpenOn, normName, onRookieScale, positionOf, spotracKey } from "@/lib/league";
import { fmtFull } from "@/lib/format";

/** "10/15/2026" → "2026-10-15". */
export const mdyIso = (mdy: string) => {
  const [m, d, y] = mdy.split("/");
  return y && m && d ? `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : mdy;
};

/** Who is on a roster today, by name. The tracker's team is the one he was on
 * the day the page was pulled; the sheet's is the one he is on. */
const ON_A_ROSTER = new Map(BASE_CONTRACTS.filter((c) => !c.deadMoney).map((c) => [normName(c.playerName), c]));

/** Options the feed shows decided: "Declined 2027 Player Option", "exercised
 * $9.98 million Team Option for 2027-28", "Declined $53.81 million Player
 * Option with Cleveland (CLE) for 2027-28". Keyed by player and season. */
const DECIDED = new Set(
  TRANSACTIONS.flatMap((t) => {
    if (!/exercised|declined/i.test(t.detail)) return [];
    const start = (t.detail.match(/Option\b.*? for (\d{4})-\d{2}/i) ?? t.detail.match(/(\d{4}) (?:Player|Team|Club|Mutual) Option/i))?.[1];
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

/** The last day an option can be picked up: June 29 before its season (Art.
 * XII §4), and for a rookie scale contract the October 31 before that, or the
 * next business day when it falls on a weekend (Art. VIII §1(a)). */
export function optionDue(c: Contract, y: ContractYear): string {
  const start = Number(y.leagueYear.slice(0, 4));
  if (y.guarantee !== "team_option" || !onRookieScale(c)) return `${start}-06-29`;
  const weekday = new Date(Date.UTC(start - 1, 9, 31)).getUTCDay();
  return weekday === 6 ? `${start - 1}-11-02` : weekday === 0 ? `${start - 1}-11-01` : `${start - 1}-10-31`;
}

const OPTION_WORDS: Partial<Record<ContractYear["guarantee"], [kind: string, note: string]>> = {
  player_option: ["PLAYER", "Player option"],
  team_option: ["CLUB", "Team option"],
  mutual_option: ["MUTUAL", "Mutual option: a player option and a team option"],
};
const aYearFrom = (iso: string) => `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}`;

/** The options on the sheet that come due in the next year, at the option's
 * salary. The tracker prints what is guaranteed of it, which is often nothing,
 * and does not list them all. */
function optionsDue(): UpcomingDecision[] {
  return [...ON_A_ROSTER].flatMap(([k, c]) =>
    c.years.flatMap((y) => {
      const words = OPTION_WORDS[y.guarantee];
      const on = words && y.leagueYear > YEAR ? optionDue(c, y) : "";
      if (!words || on < DATA_AS_OF || on > aYearFrom(DATA_AS_OF) || DECIDED.has(`${k}|${y.leagueYear.slice(0, 4)}`)) return [];
      const [year, month, day] = on.split("-").map(Number);
      const note = y.guaranteed != null ? `${words[1]}, ${fmtFull(y.guaranteed)} guaranteed` : words[1];
      return [{ date: `${month}/${day}/${year}`, on, player: c.playerName, team: c.teamId, kind: words[0], season: y.leagueYear, amount: y.salary, note }];
    }),
  );
}

/** Seasons the tracker still gives a guarantee date that are guaranteed
 * already (guarantees.json says why). */
const GUARANTEED_ALREADY = new Set(GUARANTEES_NOT_APPLIED.map((g) => `${spotracKey(g.player)}|${g.season}`));

/** The day each season on the sheet that isn't fully guaranteed will be, when
 * it is known and in the next year: what the season pays him, and how much of
 * it is his until then. What the tracker says beyond the date ("50 games or
 * the date") is kept. */
function guaranteesDue(): UpcomingDecision[] {
  return [...ON_A_ROSTER].flatMap(([k, c]) =>
    c.years.flatMap((y) => {
      const on = y.fullOn ?? (y.leagueYear === YEAR ? CALENDAR.guaranteeDate : "");
      if (y.leagueYear < YEAR || !on || on < DATA_AS_OF || on > aYearFrom(DATA_AS_OF)) return [];
      if (!isOpenOn(c, y, DATA_AS_OF) && !(y.fullOn && y.guaranteed != null)) return [];
      const [year, month, day] = on.split("-").map(Number);
      const said = UPCOMING_DEADLINES.find((r) => r.kind === "GUARANTEED" && r.season === y.leagueYear && spotracKey(r.player) === k)?.note.match(/^Guaranteed — (.+)$/)?.[1];
      const note = `${y.guaranteed ? `${fmtFull(y.guaranteed)} is guaranteed` : "Not guaranteed"} until then${said ? ` (${said})` : ""}`;
      return [{ date: `${month}/${day}/${year}`, on, player: c.playerName, team: c.teamId, kind: "GUARANTEED", season: y.leagueYear, amount: y.pays ?? y.salary, note }];
    }),
  );
}

/** Option, guarantee and qualifying-offer dates still ahead, for players on a
 * roster, each with the team he is on now. Options and guarantees are the
 * sheet's where it has them; the other dates are the tracker's. The sheet does not carry every two-way player, so
 * one it has no row for keeps the tracker's team, unless the feed's last word
 * on him is a release. */
export function upcomingDecisions(): UpcomingDecision[] {
  const guarantees = guaranteesDue();
  const ours = new Set([...guarantees.map((g) => `${spotracKey(g.player)}|${g.season}`), ...GUARANTEED_ALREADY]);
  const dates = UPCOMING_DEADLINES.flatMap((r) => {
    const c = ON_A_ROSTER.get(spotracKey(r.player));
    const on = mdyIso(r.date);
    if (/EXTENSION ELIGIBLE|CLUB|PLAYER/.test(r.kind) || on < DATA_AS_OF) return [];
    if (r.kind === "GUARANTEED" && ours.has(`${spotracKey(r.player)}|${r.season}`)) return [];
    if (!c && (!/two-way/i.test(r.note) || RELEASED.has(spotracKey(r.player)))) return [];
    return [{ ...r, team: c?.teamId ?? r.team, on }];
  });
  return [...dates, ...guarantees, ...optionsDue()].sort((a, b) => a.on.localeCompare(b.on) || a.player.localeCompare(b.player));
}

export interface ExtensionWindow { player: string; team: string; pos: string; opens: string; now: boolean }

/** Whether any extension of his contract could be signed on `day`: one from
 * its end, or one from an option turned down as part of it. */
const canExtendOn = (c: Contract, day: string) => extensionRoutes(c, day, CALENDAR).some((r) => r.open);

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
    if (opens < nextJuly && !canExtendOn(c, opens)) opens = nextJuly;
    return [{ player: c.playerName, team: c.teamId, pos: positionOf(c.playerId) ?? "", opens, now: opens === DATA_AS_OF }];
  }).sort((a, b) => a.opens.localeCompare(b.opens) || a.player.localeCompare(b.player));
}
