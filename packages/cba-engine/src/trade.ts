import type {
  LeagueConstants,
  LeagueData,
  MatchedPiece,
  RuleResult,
  TeamTradeSummary,
  Trade,
  TradeHardCap,
  TradeVerdict, ApronTier, Contract, AssignmentException } from "./types";
import {
  apronCommittedSalary,
  apronSalaryForYear,
  apronTeamSalary,
  classifyTier,
  findContract,
  salaryForYear,
  teamSalary,
  tradeSalaryForYear,
} from "./derive";
import { maxIncomingSalary, splitSide, type SidePiece } from "./matching";
import { poisonPillValues } from "./provisions";
import { isLeagueCalendar, postSeasonWindow, tradeTimingOn } from "./constants/calendar";
import { fullyGuaranteedFrom, outgoingTradeSalary } from "./guarantees";

/** Dollar tolerance for floating-point / rounding wobble in comparisons. */
const EPSILON = 1;

function fmt(n: number): string {
  return `$${(n / 1_000_000).toFixed(2)}M`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-15" → "Dec. 15, 2026"; whatever else comes in goes back out. */
export function shortDate(iso: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso);
  if (!m) return iso;
  const mon = MONTHS[Number(m[2]) - 1]!;
  return `${mon}${mon === "May" ? "" : "."} ${Number(m[3])}, ${m[1]}`;
}

/**
 * Whether a contract may be traded on `date` (ISO). A `restriction` with a
 * `tradeableFrom` lifts on that day; one without it holds on any date (a
 * 10-day contract, or a freeze nobody has dated). No date means "now",
 * which for a restricted player is no.
 */
export function tradeableOn(c: Pick<Contract, "restriction" | "tradeableFrom">, date?: string): boolean {
  if (!c.restriction) return true;
  return !!(c.tradeableFrom && date && date >= c.tradeableFrom);
}

/**
 * Can each incoming salary be assigned to a single outgoing "bin" (each bin's
 * assigned total ≤ its capacity), with no incoming split across bins? This is
 * the precise test for whether a trade requires AGGREGATING outgoing salaries:
 * aggregation is needed exactly when no such packing exists (some incoming
 * player can only be matched by combining two or more outgoing salaries). One
 * outgoing bin may absorb several smaller incoming players (a legal "split") —
 * that is not aggregation. Exact backtracking; trade sizes are tiny.
 */
function binPackable(incoming: number[], binCaps: number[]): boolean {
  if (binCaps.length === 0) return incoming.length === 0;
  const items = [...incoming].sort((a, b) => b - a);
  const rem = [...binCaps];
  const place = (i: number): boolean => {
    if (i >= items.length) return true;
    const item = items[i]!;
    const tried = new Set<number>();
    for (let b = 0; b < rem.length; b++) {
      if (tried.has(rem[b]!)) continue; // symmetry break: skip equal remainders
      if (item <= rem[b]! + EPSILON) {
        tried.add(rem[b]!);
        rem[b]! -= item;
        if (place(i + 1)) return true;
        rem[b]! += item;
      }
    }
    return false;
  };
  return place(0);
}

/** Which of these salaries add up to `total`, by position, or null. A traded
 * player exception takes whole contracts, but a trade states what it took as
 * dollars. */
function subsetSumming(salaries: number[], total: number): Set<number> | null {
  if (salaries.length > 12) return null;
  for (let mask = 1; mask < 1 << salaries.length; mask++) {
    let sum = 0;
    for (let i = 0; i < salaries.length; i++) if (mask & (1 << i)) sum += salaries[i]!;
    if (Math.abs(sum - total) <= EPSILON) return new Set(salaries.flatMap((_, i) => (mask & (1 << i) ? [i] : [])));
  }
  return null;
}

/** A salary with the player's trade bonus in it, capped at the maximum. */
const withTradeBonus = (contract: Contract, salary: number, c: LeagueConstants): number =>
  contract.tradeKickerPct ? Math.min(c.maxSalary["10+"], salary * (1 + contract.tradeKickerPct)) : salary;

/** What a player counts for the team acquiring him: his salary, and the
 * trade bonus the trade itself pays. */
export function arrivalSalary(contract: Contract, c: LeagueConstants): number {
  return withTradeBonus(contract, tradeSalaryForYear(contract, c.leagueYear), c);
}

/** Did any part of this side take back more than a Standard or Aggregated
 * exception allows (100% plus $250,000)? Then it used the Expanded one. */
export function usesExpandedPiece(t: Pick<TeamTradeSummary, "pieces">): boolean {
  return !!t.pieces?.some((p) => p.incomingSalary > p.outgoingSalary + 250_000 + EPSILON);
}

const CITE = {
  matching:
    "2023 CBA Art. VII §6(j)(1)(i)-(iv) — Traded Player Exception salary matching.",
  apronMatching:
    "2023 CBA Art. VII §6(j)(1)(i)-(ii), §6(j)(3), and §2(e) — apron teams are limited to 100% matching after the 2023-24 transition rule.",
  hardCap:
    "2023 CBA Art. VII §2(e), row E — using the Expanded Traded Player Exception hard-caps a team at the first apron for the remainder of the league year.",
  roomAbsorption:
    "2023 CBA Art. VII §6(j)(1)(v) — Room Under Salary Cap Plus $250,000.",
  secondApronAggHardCap:
    "2023 CBA Art. VII §2(e), row H — using an Aggregated Standard Traded Player Exception hard-caps a team at the second apron.",
  secondApronAgg:
    "2023 CBA Art. VII §2(e), row H — a team may not use an Aggregated Standard Traded Player Exception if its post-trade Apron Team Salary exceeds the second apron.",
  secondApronCash:
    "2023 CBA Art. VII §2(e), row I — paying cash in a trade hard-caps a team at the second apron and is barred if post-trade Apron Team Salary would exceed it.",
  notGuaranteed:
    "2023 CBA Art. VII §6(j)(6) — for matching, a traded player's salary leaves out what he has not earned and is not guaranteed; from January 8 through the last day of the Regular Season all of it counts.",
  poisonPill:
    "2023 CBA Art. VII §8(g) — only for whether the acquiring team has Room, a rookie-scale extension's current salary is deemed the average of it and the extension's salaries.",
  noMinimumAggregate:
    "2023 CBA Art. VII §6(j)(4)(ii) — outside Dec. 15 through the trade deadline, an aggregation of three or more outgoing players for fewer replacements may include no more than one minimum traded player.",
  eligibility:
    "2023 CBA Art. VII §8(d), §8(f) — recently signed players and certain extensions are trade-restricted.",
  noAggregate:
    "2023 CBA Art. VII §6(j)(4)(i) — a player acquired by trade may not be aggregated with other salaries for two months after being acquired.",
  unknownPlayer: "Apron engine — referenced player has no contract in the dataset.",
  rowF: "2023 CBA · Art. VII §2(e) transaction restrictions, row F.",
  taxpayerMidLevel:
    "2023 CBA Art. VII §2(e)(2)(iii)(B) — a team that has signed a player with the Taxpayer Mid-Level Salary Exception may not engage in any transaction in rows A through F of the Transaction Restrictions Table that Salary Cap Year.",
  rowJ: "2023 CBA · Art. VII §2(e)(4), row J — using a traded-player exception that arose from a sign-and-trade hard-caps a team at the second apron and is barred if post-trade Apron Team Salary would exceed it.",
  subsequentYearTest:
    "2023 CBA Art. VII §2(e)(2)(ii)(A), §2(e)(3) — after the last day of the Regular Season, a row E–J transaction may not leave the team's Apron Team Salary for the Subsequent Salary Cap Year (options exercised, no ETOs) over the applicable apron, taken at the current year's amount.",
  subsequentYearHardCap:
    "2023 CBA Art. VII §2(e)(2)(ii)(B) — a row E–J transaction made between the day after the last day of the Regular Season and June 30 hard-caps the team at that apron through the end of the Subsequent Salary Cap Year.",
} as const;

type HardCapRow = TradeHardCap["row"];
const ROW_LEVEL: Record<HardCapRow, TradeHardCap["level"]> = {
  A: "first_apron",
  B: "first_apron",
  E: "first_apron",
  F: "first_apron",
  H: "second_apron",
  I: "second_apron",
  J: "second_apron",
};
const ROW_CITE: Record<HardCapRow, string> = {
  A: "2023 CBA · Art. VII §2(e)(4), row A — a team that signs or acquires a player with the Bi-annual Exception is hard-capped at the first apron.",
  B: "2023 CBA · Art. VII §2(e)(4), row B — a team that signs or acquires a player with the Non-Taxpayer Mid-Level Salary Exception is hard-capped at the first apron.",
  E: CITE.hardCap,
  F: CITE.rowF,
  H: CITE.secondApronAggHardCap,
  I: CITE.secondApronCash,
  J: CITE.rowJ,
};

/**
 * What each signing exception allows when it takes a contract by assignment.
 * The size is the app's to track; the remaining term and the hard cap are the
 * agreement's: "the remaining term of a Player Contract acquired by
 * assignment pursuant to the Bi-annual Exception may not exceed two (2)
 * Seasons in length" (§6(d)(2)), four for the non-taxpayer mid-level
 * (§6(e)(2)), three for the room mid-level (§6(g)(2)). The room mid-level is
 * subject to §6(n) only, not §2(e): it sets no hard cap.
 */
export const ASSIGNMENT_EXCEPTIONS: Record<
  AssignmentException,
  { name: string; maxRemainingSeasons: number; row: "A" | "B" | null; citation: string }
> = {
  bae: {
    name: "bi-annual exception",
    maxRemainingSeasons: 2,
    row: "A",
    citation: "2023 CBA · Art. VII §6(d)(1)–(2) — the Bi-annual Exception may sign or acquire by assignment; an acquired contract may have no more than two seasons left.",
  },
  ntmle: {
    name: "non-taxpayer mid-level exception",
    maxRemainingSeasons: 4,
    row: "B",
    citation: "2023 CBA · Art. VII §6(e)(1)–(2) — the Non-Taxpayer Mid-Level Salary Exception may sign or acquire by assignment; an acquired contract may have no more than four seasons left.",
  },
  room_mle: {
    name: "room mid-level exception",
    maxRemainingSeasons: 3,
    row: null,
    citation: "2023 CBA · Art. VII §6(g)(1)–(2) — the Mid-Level Salary Exception for Room Teams may sign or acquire by assignment; an acquired contract may have no more than three seasons left.",
  },
};

/** Seasons left on a contract, this one included. Option years are part of
 * the term. */
export function remainingSeasons(contract: Contract, leagueYear: string): number {
  return contract.years.filter((y) => y.leagueYear >= leagueYear).length;
}

/**
 * What an acquired contract counts against a signing exception: its
 * "post-assignment Salaries and Unlikely Bonuses" for the current Salary Cap
 * Year (§6(d)(1), §6(e)(1), §6(g)(1)). Post-assignment: a trade bonus is in.
 */
export function assignmentCharge(contract: Contract, c: LeagueConstants): number {
  const row = contract.years.find((y) => y.leagueYear === c.leagueYear);
  if (!row) return 0;
  const salary = contract.tradeKickerPct
    ? Math.min(c.maxSalary["10+"], row.salary * (1 + contract.tradeKickerPct))
    : row.salary;
  return salary + (row.excludedPerformanceBonus ?? 0);
}

/** Incoming salary that still has to be matched: what no traded-player
 * exception and no signing exception took. */
export function matchableIncoming(t: Pick<TeamTradeSummary, "incomingSalary" | "tpeAbsorbed" | "exceptionAbsorbed">): number {
  return t.incomingSalary - (t.tpeAbsorbed ?? 0) - (t.exceptionAbsorbed ?? 0);
}

/**
 * Apron Team Salary for `leagueYear` after the trade, counted the way
 * §2(e)(3)(i) projects the Subsequent Salary Cap Year: every option year is in
 * (options exercised, ETOs not), and nothing else happens before then. Players
 * moving count at their salary for that year. Trade bonuses are left out — the
 * CBA lets the team allocate one across the remaining seasons.
 */
function postTradeApronSalaryFor(
  data: LeagueData,
  teamId: string,
  trade: Trade,
  c: LeagueConstants,
): number {
  let salary = apronCommittedSalary(data, teamId, c);
  for (const m of trade.players) {
    if (m.from === m.to) continue;
    const contract = findContract(data, m.playerId);
    if (!contract) continue;
    if (m.from === teamId) salary -= apronSalaryForYear(contract, c);
    if (m.to === teamId) salary += apronSalaryForYear(contract, c);
  }
  return salary;
}

interface TeamLegs {
  outgoingPlayerIds: string[];
  outgoingPlayerSalaries: number[];
  incomingPlayerSalaries: number[];
  /** Who each incoming salary belongs to, in the same order. */
  incomingPlayerIds: string[];
  /** The same legs valued for a cap-ROOM absorption: a rookie-scale extension
   * in its poison-pill window counts at its §8(g) average here, and only here. */
  incomingRoomSalaries: number[];
  /** Incoming players in the poison-pill window, for the explanation. */
  poisonPillPlayers: { name: string; actual: number; room: number }[];
  /** Players sent out who count for less than their salary (§6(j)(6)). */
  notGuaranteed: NonNullable<TeamTradeSummary["notGuaranteed"]>;
  outgoingCapSalaries: number[];
  incomingCapSalaries: number[];
  outgoingMinimumFlags: boolean[];
  incomingCount: number;
}

function isMinimumTradedPlayer(
  contract: ReturnType<typeof findContract>,
  salary: number,
  c: LeagueConstants,
): boolean {
  const yos = Math.min(contract?.yearsOfService ?? 10, 10);
  const minimumForPlayer = c.minimumSalaries[yos] ?? c.minimumSalaries[0] ?? 0;
  return (
    !!contract?.minimumSalary ||
    /minimum/i.test(contract?.signedUsing ?? "") ||
    (minimumForPlayer > 0 && salary <= minimumForPlayer + EPSILON)
  );
}

function legsFor(
  data: LeagueData,
  teamId: string,
  trade: Trade,
  c: LeagueConstants,
  checks: RuleResult[],
): TeamLegs {
  const ly = c.leagueYear;
  const outgoingPlayerIds: string[] = [];
  const outgoingPlayerSalaries: number[] = [];
  const incomingPlayerSalaries: number[] = [];
  const incomingPlayerIds: string[] = [];
  const incomingRoomSalaries: number[] = [];
  const poisonPillPlayers: TeamLegs["poisonPillPlayers"] = [];
  const notGuaranteed: TeamLegs["notGuaranteed"] = [];
  const outgoingCapSalaries: number[] = [];
  const incomingCapSalaries: number[] = [];
  const outgoingMinimumFlags: boolean[] = [];
  let incomingCount = 0;

  for (const m of trade.players) {
    if (m.from !== teamId && m.to !== teamId) continue;
    const contract = findContract(data, m.playerId);
    if (!contract) {
      checks.push({
        ruleId: "unknown_player",
        ok: false,
        teamId,
        reason: `Player "${m.playerId}" is referenced in the trade but has no contract in the dataset.`,
        citation: CITE.unknownPlayer,
      });
      continue;
    }
    const capSalary = salaryForYear(contract, ly);
    const tradeSalary = tradeSalaryForYear(contract, ly);
    if (m.from === teamId) {
      // Money he hasn't earned and isn't guaranteed doesn't count (§6(j)(6)).
      const sent = outgoingTradeSalary(contract, c, trade.date);
      if (sent < tradeSalary - EPSILON) {
        const y = contract.years.find((x) => x.leagueYear === ly)!;
        const fullFrom = isLeagueCalendar(c.calendar) && !postSeasonWindow(trade.date, c) ? fullyGuaranteedFrom(y, c.calendar) : undefined;
        notGuaranteed.push({ name: contract.playerName, salary: tradeSalary, counts: sent, ...(fullFrom ? { fullFrom } : {}) });
      }
      // Base-Year Compensation: the sending team's outgoing value is reduced.
      const outValue =
        contract.bycPriorSalary != null
          ? Math.max(sent * 0.5, contract.bycPriorSalary)
          : sent;
      outgoingPlayerIds.push(m.playerId);
      outgoingPlayerSalaries.push(outValue);
      outgoingCapSalaries.push(capSalary);
      outgoingMinimumFlags.push(isMinimumTradedPlayer(contract, capSalary, c));
    }
    if (m.to === teamId) {
      // Trade kicker: a trade bonus is added to the salary the ACQUIRING team
      // takes on for matching, capped at the player's maximum.
      const incomingCap = withTradeBonus(contract, capSalary, c);
      const baseIncomingTrade = arrivalSalary(contract, c);
      // Art. VII §8(g): the poison-pill average applies "only for purposes of
      // determining whether the acquiring Team has Room". A team matching
      // salaries over the cap takes him at what he is paid. validateTrade
      // picks which value applies.
      const roomValue = contract.poisonPillExtensionSalaries?.length
        ? poisonPillValues(baseIncomingTrade, contract.poisonPillExtensionSalaries).acquiringValue
        : baseIncomingTrade;
      incomingPlayerSalaries.push(baseIncomingTrade);
      incomingPlayerIds.push(m.playerId);
      incomingRoomSalaries.push(roomValue);
      incomingCapSalaries.push(incomingCap);
      incomingCount += 1;
      if (roomValue !== baseIncomingTrade) {
        poisonPillPlayers.push({ name: contract.playerName, actual: baseIncomingTrade, room: roomValue });
      }
    }
  }

  return {
    outgoingPlayerIds,
    outgoingPlayerSalaries,
    incomingPlayerSalaries,
    incomingPlayerIds,
    incomingRoomSalaries,
    poisonPillPlayers,
    notGuaranteed,
    outgoingCapSalaries,
    incomingCapSalaries,
    outgoingMinimumFlags,
    incomingCount,
  };
}

/**
 * Validate a proposed trade against the 2023 CBA. Returns a structured verdict
 * where every failed check carries a plain-English reason and a citation, so
 * the UI can explain exactly *why* a trade is illegal.
 *
 * Scope: salary matching by apron tier, the expanded-matching hard cap, the
 * second-apron no-aggregation (post-trade basis) and no-cash-out rules, trade
 * eligibility freezes, the 2-month post-acquisition aggregation freeze, BYC,
 * trade kickers, and a signing exception that takes a contract by assignment
 * (size, remaining term, rows A and B). Cap holds, sign-and-trade legality, TPE ledger selection,
 * and the Stepien pick ledger are enforced by the app layer on top of this
 * verdict.
 */
export function validateTrade(
  data: LeagueData,
  trade: Trade,
  c: LeagueConstants,
): TradeVerdict {
  const checks: RuleResult[] = [];
  const teams: TeamTradeSummary[] = [];
  const hardCaps: TradeHardCap[] = [];
  // Art. VII §2(e)(2)(ii): a trade made after the last day of the Regular
  // Season answers to the Subsequent Salary Cap Year as well.
  const window = postSeasonWindow(trade.date, c);

  for (const teamId of trade.teams) {
    /** Restriction-table rows E–J this team's side of the trade engages. */
    const rows = new Set<HardCapRow>();
    const {
      outgoingPlayerIds,
      outgoingPlayerSalaries,
      incomingPlayerSalaries,
      incomingPlayerIds,
      incomingRoomSalaries,
      poisonPillPlayers,
      notGuaranteed,
      outgoingCapSalaries,
      incomingCapSalaries,
      outgoingMinimumFlags,
      incomingCount,
    } = legsFor(
      data,
      teamId,
      trade,
      c,
      checks,
    );

    const outgoingSalary = outgoingPlayerSalaries.reduce((a, b) => a + b, 0);
    const incomingActual = incomingPlayerSalaries.reduce((a, b) => a + b, 0);
    const incomingRoom = incomingRoomSalaries.reduce((a, b) => a + b, 0);
    const outgoingCapSalary = outgoingCapSalaries.reduce((a, b) => a + b, 0);
    const incomingCapSalary = incomingCapSalaries.reduce((a, b) => a + b, 0);

    const signedPre = teamSalary(data, teamId, c.leagueYear);
    const pre = apronTeamSalary(data, teamId, c);
    // What a contract adds to Apron Team Salary beyond its Salary goes where
    // the contract goes: unlikely bonuses (excluded from Salary by Art. VII
    // §3(d), added back by §2(e)(1)(i)) and the two-year-minimum add-back.
    // Dejounte Murray carries $2,435,997 of unlikely bonuses. When New Orleans
    // sent him to Phoenix on Dec 3, 2026 that money stayed on New Orleans'
    // side of this sum and never reached Phoenix's, so each team's room under
    // its hard cap was off by that much, in opposite directions.
    const apronExtras = trade.players.reduce((sum, m) => {
      if (m.from === m.to || (m.from !== teamId && m.to !== teamId)) return sum;
      const k = findContract(data, m.playerId);
      if (!k) return sum;
      const extra = apronSalaryForYear(k, c) - salaryForYear(k, c.leagueYear);
      return sum + (m.to === teamId ? extra : -extra);
    }, 0);
    const post = pre - outgoingCapSalary + incomingCapSalary + apronExtras;
    const preTier = classifyTier(pre, c);
    const postTier = classifyTier(post, c);
    // Kept free-agent holds consume below-cap absorption room (they're Team
    // Salary for room purposes) — but never change apron tier.
    const capRoom = c.salaryCap - signedPre - (trade.capHolds?.[teamId] ?? 0);
    // Whether a team is UNDER THE CAP is a Team Salary question — unlikely
    // bonuses are excluded from Salary (Art. VII §3(d)) and only added back
    // for the aprons (§2(e)(1)(i)). Chicago sits $2M under the cap on salary
    // and $0.2M over it on apron salary; its room is real. The apron bands
    // (100% matching) are read from apron salary, as the aprons are.
    const capTier = classifyTier(signedPre, c);
    const matchTier: ApronTier = capTier === "below_cap" ? "below_cap" : preTier;

    // Once a team has signed someone with its taxpayer mid-level, rows A–F are
    // closed to it for the year, even if it is under both aprons. Houston is:
    // $200 million on Dec 30, 2026, and Marcus Smart signed with it in July.
    const midLevel = data.taxpayerMidLevel?.[teamId];
    const barred = !!midLevel && (!trade.date || trade.date >= midLevel.on);
    const whyBarred = `${teamId} used its taxpayer mid-level exception${midLevel?.player ? ` on ${midLevel.player}` : ""} this season`;

    const allowance = post > c.firstApron + EPSILON ? 0 : c.tradeMatch.addOn;
    let match = maxIncomingSalary(outgoingSalary, matchTier, capRoom, c, { addOn: allowance, leaving: outgoingCapSalary, noExpanded: barred });
    // A below-cap team may absorb into Room or match like an over-cap team.
    // Only the Room path sees the §8(g) poison-pill value; if that path no
    // longer fits, the team can still match at the actual salaries.
    let incomingSalary = incomingActual;
    if (match.rule === "cap_room_absorption" && incomingRoom > incomingActual) {
      const viaMatching = maxIncomingSalary(outgoingSalary, "over_cap", capRoom, c, { addOn: allowance, noExpanded: barred });
      if (incomingRoom <= match.maxIncoming + EPSILON || incomingActual > viaMatching.maxIncoming + EPSILON) {
        incomingSalary = incomingRoom;
      } else {
        match = viaMatching;
      }
    }
    for (const pp of poisonPillPlayers) {
      const viaRoom = match.rule === "cap_room_absorption";
      checks.push({
        ruleId: "poison_pill_incoming_value",
        ok: true,
        teamId,
        reason: viaRoom
          ? `${pp.name} is in the poison-pill window and ${teamId} is absorbing him into cap room, so he counts at ${fmt(pp.room)} (his current and extension salaries averaged), not his ${fmt(pp.actual)}.`
          : `${pp.name} is in the poison-pill window, but ${teamId} is matching salaries rather than using cap room, so he counts at his actual ${fmt(pp.actual)}.`,
        citation: CITE.poisonPill,
      });
    }

    // Said on both sides of the ruling: the total a team "sends" is then less
    // than the salaries on its sheet add up to.
    const sentShort = notGuaranteed.map((p) => `${p.name} counts for ${fmt(p.counts)} of his ${fmt(p.salary)}`).join(", and ");
    const whyShort = window
      ? "after the Regular Season a trade counts next season's salary, and only the part that is guaranteed"
      : `the rest isn't guaranteed yet (from ${shortDate(notGuaranteed.map((p) => p.fullFrom ?? "").sort().at(-1) ?? "")} all of it would count)`;
    if (notGuaranteed.length) {
      checks.push({
        ruleId: "not_guaranteed_outgoing",
        ok: true,
        teamId,
        reason: `${sentShort} going out of ${teamId}: ${whyShort}.`,
        citation: CITE.notGuaranteed,
      });
    }

    // Salary absorbed into a traded-player exception needs no matching —
    // it still counts fully toward post-trade (apron) salary.
    const tpe = trade.tpeUse?.[teamId];
    const tpeAbsorbed = Math.min(tpe?.amount ?? 0, incomingSalary);

    // A signing exception that takes contracts by assignment (§6(d)(1),
    // §6(e)(1), §6(g)(1)). Eric Pincus's Dec 4, 2026 four-team Lakers trade
    // sent Bronny James to Chicago and Jaden Hardy to Brooklyn for no player
    // back, each into the room mid-level; until Dec 14 the engine only knew
    // matching and traded-player exceptions and blocked both legs. The named
    // players need no matching. They still count toward post-trade salary.
    const viaException = trade.exceptionUse?.[teamId];
    let exceptionAbsorbed = 0;
    if (viaException) {
      const spec = ASSIGNMENT_EXCEPTIONS[viaException.exception];
      const taken: Contract[] = [];
      const problems: string[] = [];
      for (const id of new Set(viaException.playerIds)) {
        const at = incomingPlayerIds.indexOf(id);
        const k = at >= 0 ? findContract(data, id) : undefined;
        if (!k) {
          problems.push(`"${id}" is not coming to ${teamId} in this trade`);
          continue;
        }
        taken.push(k);
        // The value the matching test would have used for him.
        exceptionAbsorbed +=
          (incomingSalary === incomingRoom && incomingRoom !== incomingActual ? incomingRoomSalaries[at] : incomingPlayerSalaries[at]) ?? 0;
      }
      exceptionAbsorbed = Math.min(exceptionAbsorbed, incomingSalary - tpeAbsorbed);
      const names = taken.map((k) => k.playerName).join(" and ");
      const charge = taken.reduce((sum, k) => sum + assignmentCharge(k, c), 0);
      // Each of these exceptions expires "at the start of the Team's last
      // game of the Regular Season" (§6(d)(5), §6(e)(6), §6(g)(5)).
      if (window) problems.push(`the ${spec.name} expired with the Regular Season`);
      for (const k of taken) {
        const left = remainingSeasons(k, c.leagueYear);
        if (left > spec.maxRemainingSeasons) {
          problems.push(
            `${k.playerName} has ${left} seasons left on his contract, and the ${spec.name} can take one with no more than ${spec.maxRemainingSeasons}`,
          );
        }
      }
      if (charge > viaException.available + EPSILON) {
        problems.push(
          `${names || "the contracts named"} count${taken.length === 1 ? "s" : ""} ${fmt(charge)} against it (salary and unlikely bonuses) and ${teamId} has ${fmt(viaException.available)} of it left`,
        );
      }
      checks.push({
        ruleId: "exception_absorption",
        ok: problems.length === 0,
        teamId,
        reason: problems.length === 0
          ? `${teamId} takes ${names} into its ${spec.name} (${fmt(charge)} of the ${fmt(viaException.available)} it has left) — that salary needs no matching.`
          : `${teamId} cannot use its ${spec.name} here: ${problems.join("; ")}.`,
        citation: spec.citation,
      });
      // Rows A and B: the bi-annual and the non-taxpayer mid-level cannot
      // leave the team over the first apron, and using one hard-caps it there.
      if (spec.row) {
        rows.add(spec.row);
        const apronOk = post <= c.firstApron + EPSILON;
        checks.push({
          ruleId: "exception_first_apron",
          ok: apronOk && !barred,
          teamId,
          reason: barred
            ? `${teamId} cannot acquire a player with its ${spec.name}: ${whyBarred}, which closes the ${spec.name} to it at any payroll.`
            : apronOk
            ? `${teamId} acquires a player with its ${spec.name} and stays under the first apron (${fmt(post)} ≤ ${fmt(c.firstApron)}) — hard-capped there for the year.`
            : `${teamId} cannot acquire a player with its ${spec.name}: it would finish at ${fmt(post)}, over the first apron (${fmt(c.firstApron)}) — restriction-table row ${spec.row}.`,
          citation: barred ? CITE.taxpayerMidLevel : ROW_CITE[spec.row],
        });
      }
    }
    const matchable = incomingSalary - tpeAbsorbed - exceptionAbsorbed;

    // Who still has to be matched, by position. A player an exception took
    // whole is replaced by nobody.
    const byException = new Set(exceptionAbsorbed > 0 ? viaException!.playerIds : []);
    const notTaken = incomingPlayerIds.flatMap((id, i) => (byException.has(id) ? [] : [i]));
    const byTpe = tpeAbsorbed > 0 ? subsetSumming(notTaken.map((i) => incomingPlayerSalaries[i]!), tpeAbsorbed) : new Set<number>();
    const toMatch = byTpe ? notTaken.filter((_, k) => !byTpe.has(k)) : notTaken;
    const toMatchSalaries = toMatch.map((i) => incomingPlayerSalaries[i]!);

    // Acquired by trade inside two months: his salary can't be combined with
    // another's (§6(j)(4)(i)).
    const outgoingContracts = outgoingPlayerIds.map((id) => findContract(data, id)!);
    const frozen = outgoingContracts.map(
      (k) => !!k.noAggregate && !(k.aggregateFrom && trade.date && trade.date >= k.aggregateFrom),
    );
    // Each frozen player is his own exception (salary plus the allowance) and
    // the others form one aggregate exception. If the players coming back fit
    // in those, nobody's salary was combined who can't be.
    const frozenFits =
      !frozen.some(Boolean) ||
      outgoingPlayerIds.length < 2 ||
      binPackable(toMatchSalaries, [
        ...outgoingPlayerSalaries.filter((_, i) => frozen[i]).map((s) => s + allowance),
        outgoingPlayerSalaries.reduce((sum, s, i) => (frozen[i] ? sum : sum + s), 0) + allowance,
      ]);

    // A side that fails as one sum, or that would have to combine a player it
    // can't, may still work as several exceptions used together: see
    // `splitSide`. The expanded exception is not open to a team that finishes
    // over the first apron (row E).
    const oneSumFits = matchable <= match.maxIncoming + EPSILON;
    // A caller that knows the day need not also know the bucket: the share
    // card and the hard-cap replay passed a date and no timing, and would
    // have judged a January trade by the offseason rule.
    const timing = trade.timing ?? tradeTimingOn(trade.date, c.calendar);
    const inParts = (noExpanded: boolean): SidePiece[] | null => {
      if (
        (oneSumFits && frozenFits) ||
        trade.oneSum ||
        !byTpe ||
        outgoingPlayerIds.length < 2 ||
        toMatch.length < 1 ||
        post > c.firstApron + EPSILON
      )
        return null;
      return splitSide(
        outgoingPlayerSalaries.map((salary, i) => ({ salary, alone: frozen[i] })),
        toMatchSalaries,
        c,
        {
          addOn: allowance,
          noExpanded,
          // §6(j)(4)(ii), on each aggregation: outside Dec. 15 to the
          // deadline, three or more for fewer can include one minimum player.
          allow: (p) =>
            timing === "dec15_to_deadline" ||
            p.out.length < 3 ||
            p.in.length >= p.out.length ||
            p.out.filter((i) => outgoingMinimumFlags[i]).length <= 1,
        },
      );
    };
    const split = inParts(barred);
    const nameOf = (id: string) => findContract(data, id)?.playerName ?? id;
    const pieces: MatchedPiece[] | undefined = split?.map((p) => ({
      out: p.out.map((i) => outgoingPlayerIds[i]!),
      in: p.in.map((i) => incomingPlayerIds[toMatch[i]!]!),
      outNames: p.out.map((i) => nameOf(outgoingPlayerIds[i]!)),
      inNames: p.in.map((i) => nameOf(incomingPlayerIds[toMatch[i]!]!)),
      outgoingSalary: p.out.reduce((sum, i) => sum + outgoingPlayerSalaries[i]!, 0),
      incomingSalary: p.in.reduce((sum, i) => sum + toMatchSalaries[i]!, 0),
      maxIncoming: p.maxIncoming,
      matchingRule: p.rule,
    }));
    const maxIncoming = pieces ? pieces.reduce((sum, p) => sum + p.maxIncoming, 0) : match.maxIncoming;

    teams.push({
      teamId,
      preTradeSalary: pre,
      postTradeSalary: post,
      preTradeTier: preTier,
      postTradeTier: postTier,
      outgoingSalary,
      incomingSalary,
      outgoingCapSalary,
      incomingCapSalary,
      maxIncomingAllowed: maxIncoming,
      matchingRule: pieces ? (barred ? "standard_split" : "expanded_split") : match.rule,
      ...(barred ? { noExpanded: true as const } : {}),
      ...(pieces ? { pieces } : {}),
      ...(notGuaranteed.length ? { notGuaranteed } : {}),
      ...(tpeAbsorbed > 0 ? { tpeAbsorbed } : {}),
      ...(viaException && exceptionAbsorbed > 0 ? { exceptionAbsorbed, exceptionUsed: viaException.exception } : {}),
    });

    if (tpeAbsorbed > 0) {
      checks.push({
        ruleId: "tpe_absorption",
        ok: true,
        teamId,
        reason: `${teamId} absorbs ${fmt(tpeAbsorbed)} of incoming salary into a traded-player exception${
          tpe?.label ? ` (${tpe.label})` : ""
        } — that salary needs no matching.`,
        citation: "2023 CBA · Art. VII §6(j)(1)(i) — Standard Traded Player Exception.",
      });
      // Restriction-table row F: a TPE that arose in a prior Regular Season
      // (or a prior offseason whose following Regular Season has ended) cannot
      // be used if post-trade apron salary would exceed the first apron — and
      // using one hard-caps the team there. A TPE that arose in the CURRENT
      // offseason is exempt until after the following Regular Season, so key
      // off `firstApronCap` (falling back to `preExisting` for legacy callers)
      // rather than `preExisting`, which merely means "standing before now".
      if (tpe && (tpe.firstApronCap ?? tpe.preExisting)) {
        rows.add("F");
        const rowFOk = post <= c.firstApron + EPSILON;
        checks.push({
          ruleId: "tpe_first_apron",
          ok: rowFOk && !barred,
          teamId,
          reason: barred
            ? `${teamId} cannot use a traded-player exception left from last season: ${whyBarred}, which closes those to it at any payroll.`
            : rowFOk
            ? `${teamId} uses a pre-existing traded-player exception and stays under the first apron (${fmt(post)} ≤ ${fmt(c.firstApron)}) — hard-capped there for the year.`
            : `${teamId} cannot use a pre-existing traded-player exception: it would finish at ${fmt(post)}, over the first apron (${fmt(c.firstApron)}) — restriction-table row F.`,
          citation: barred ? CITE.taxpayerMidLevel : CITE.rowF,
        });
      }
      // Row J: an exception "in respect of a Player Contract signed and traded
      // pursuant to Section 8(e)(1)" stops at the second apron, whenever it
      // arose. Denver's $10.2 million for Peyton Watson is one.
      if (tpe?.signAndTrade) {
        rows.add("J");
        const rowJOk = post <= c.secondApron + EPSILON;
        checks.push({
          ruleId: "tpe_second_apron",
          ok: rowJOk,
          teamId,
          reason: rowJOk
            ? `${teamId} uses a traded-player exception that came from a sign-and-trade and stays under the second apron (${fmt(post)} ≤ ${fmt(c.secondApron)}) — hard-capped there for the year.`
            : `${teamId} cannot use a traded-player exception that came from a sign-and-trade: it would finish at ${fmt(post)}, over the second apron (${fmt(c.secondApron)}) — restriction-table row J.`,
          citation: CITE.rowJ,
        });
      }
    }

    // --- Rule 1: salary matching (on the non-TPE portion) ---
    const matchOk = oneSumFits || !!pieces;
    const nameList = (names: string[]) =>
      names.length <= 1 ? (names[0] ?? "nobody") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    // Said when it was tried, so nobody has to wonder whether it was.
    const triedParts =
      !matchOk && !trade.oneSum && post <= c.firstApron + EPSILON && outgoingPlayerIds.length >= 2 && toMatch.length >= 2
        ? " Matching its players separately doesn't work either."
        : "";
    const isApronTeam = preTier === "first_apron" || preTier === "second_apron";
    // Would the expanded exception have covered it? Then that is the rule the
    // trade fails, and not the sum.
    const barStopsIt =
      barred &&
      !matchOk &&
      !isApronTeam &&
      post <= c.firstApron + EPSILON &&
      (matchable <= maxIncomingSalary(outgoingSalary, matchTier, capRoom, c, { addOn: allowance, leaving: outgoingCapSalary }).maxIncoming + EPSILON ||
        !!inParts(false));
    const allowanceNote =
      allowance === 0 ? "; the $250k allowance is removed because post-trade apron salary exceeds the first apron" : "";
    checks.push({
      ruleId: "salary_matching",
      ok: matchOk,
      teamId,
      reason: pieces
        ? `${teamId} sends ${fmt(outgoingSalary)} and takes back ${fmt(matchable)}, matched in ${pieces.length} parts: ${pieces
            .map((p) => `${nameList(p.outNames)} (${fmt(p.outgoingSalary)}) for ${nameList(p.inNames)} (${fmt(p.incomingSalary)}, limit ${fmt(p.maxIncoming)})`)
            .join("; ")}.`
        : matchOk
        ? `${teamId} sends ${fmt(outgoingSalary)} and takes back ${fmt(
            matchable,
          )}${tpeAbsorbed > 0 ? " (after TPE absorption)" : exceptionAbsorbed > 0 ? " (after what its exception takes)" : ""} — within its ${fmt(match.maxIncoming)} limit (${match.ruleLabel}${allowanceNote}).`
        : `${teamId} can take back at most ${fmt(match.maxIncoming)} for ${fmt(
            outgoingSalary,
          )} sent out (${match.ruleLabel}${allowanceNote}), but is acquiring ${fmt(
            matchable,
          )}${tpeAbsorbed > 0 ? " outside its TPE" : exceptionAbsorbed > 0 ? " outside its exception" : ""} — over by ${fmt(matchable - match.maxIncoming)}.${triedParts}${
            barStopsIt ? ` Expanded matching would allow it, and that is closed to ${teamId} at any payroll: ${whyBarred}.` : ""
          }${sentShort ? ` ${sentShort}: ${whyShort}.` : ""}`,
      citation: barStopsIt ? CITE.taxpayerMidLevel : isApronTeam ? CITE.apronMatching : CITE.matching,
    });

    // --- Rule 2: expanded matching hard-caps at the first apron ---
    // Taking back more than you send hard-caps you at the first apron, so the
    // resulting salary may not exceed it. Only relevant for sub-apron teams.
    // TPE-absorbed salary doesn't use expanded matching (row F above owns the
    // pre-existing-TPE apron consequences), so the test runs on `matchable`.
    const tookBackMore = matchable > outgoingSalary + EPSILON || usesExpandedPiece({ pieces });
    const subApron =
      preTier === "below_cap" || preTier === "over_cap" || preTier === "taxpayer" || !!pieces;
    // A barred team never gets here with the expanded exception: up to
    // $250,000 more than it sent is the Standard one, which is not in row E.
    if (subApron && tookBackMore && !barred) {
      const hardCapOk = post <= c.firstApron + EPSILON;
      const expandedMatching = !!pieces || match.rule !== "cap_room_absorption";
      if (expandedMatching) rows.add("E");
      checks.push({
        ruleId: "hard_cap_first_apron",
        ok: !expandedMatching || hardCapOk,
        teamId,
        reason: !expandedMatching
          ? `${teamId} absorbs the extra salary with cap room, not the Expanded Traded Player Exception, so row E does not create a first-apron hard cap.`
          : hardCapOk
          ? `${teamId} ${matchable > outgoingSalary + EPSILON ? "takes back more than it sends" : "uses the expanded exception for part of its side"} but stays under the first apron (${fmt(
              post,
            )} ≤ ${fmt(c.firstApron)}).`
          : `${teamId} takes back more than it sends, which hard-caps it at the first apron (${fmt(
              c.firstApron,
            )}); this trade would put it at ${fmt(post)} — ${fmt(
              post - c.firstApron,
            )} over the hard cap.`,
        citation: expandedMatching ? CITE.hardCap : CITE.roomAbsorption,
      });
    }

    // --- Rule 3: second apron cannot aggregate salaries ---
    // A team may not combine 2+ outgoing salaries to acquire a player if its
    // apron team salary IMMEDIATELY FOLLOWING the transaction is above the
    // second apron (Art. VII §2(e)(2)(i)(A)) — so a team that starts above the
    // line may still aggregate in a trade that itself sheds it to or below the
    // line (that choice hard-caps it at the second apron for the year). Each
    // outgoing player is its own matching bin (100% capacity). The deal is
    // non-aggregating iff the incoming salaries can be packed so every incoming
    // fits within a single outgoing bin — one bin may absorb several smaller
    // incoming (a legal split); aggregation is required only when no such
    // packing exists.
    const overSecondApronAfter = classifyTier(post, c) === "second_apron";
    // Each outgoing player is its own Standard TPE, which absorbs incoming up
    // to 100% of that player's salary PLUS the $250k allowance (§6(j)(1)(i)) —
    // so a bin's capacity is salary + allowance, not the raw salary. Without
    // this, a non-aggregated 2-for-2 taking back even a little over a single
    // outgoing was misread as aggregation and needlessly hard-capped at the
    // second apron. `allowance` is already 0 once post-trade salary clears the
    // first apron (§6(j)(3)), so genuine over-apron aggregations still register.
    // A side matched in parts has answered this already: it used the expanded
    // exception, whose hard cap (row E) is the tighter one.
    const aggregating =
      !pieces &&
      outgoingPlayerSalaries.length >= 2 &&
      !binPackable(
        toMatchSalaries,
        outgoingPlayerSalaries.map((s) => s + allowance),
      );
    if (aggregating) {
      rows.add("H");
      checks.push({
        ruleId: overSecondApronAfter
          ? "second_apron_no_aggregation"
          : "hard_cap_second_apron_aggregation",
        ok: !overSecondApronAfter,
        teamId,
        reason: overSecondApronAfter
          ? `${teamId} would finish over the second apron and so cannot aggregate salaries: at least one incoming salary can only be matched by combining two or more outgoing players. (Aggregating is only legal if the trade itself drops the team to or below the second apron.)`
          : `${teamId} uses aggregated trade matching and finishes at ${fmt(post)}, at or below the second apron (${fmt(c.secondApron)}) — legal, but row H hard-caps it at the second apron for the season.`,
        citation: overSecondApronAfter ? CITE.secondApronAgg : CITE.secondApronAggHardCap,
      });
      const minCount = outgoingMinimumFlags.filter(Boolean).length;
      if (
        timing !== "dec15_to_deadline" &&
        outgoingPlayerSalaries.length >= 3 &&
        incomingCount < outgoingPlayerSalaries.length &&
        minCount > 1
      ) {
        checks.push({
          ruleId: "minimum_traded_player_aggregation",
          ok: false,
          teamId,
          reason: `${teamId} aggregates ${outgoingPlayerSalaries.length} outgoing players for fewer incoming players outside the Dec. 15-to-deadline window and includes ${minCount} minimum-salary players; the CBA allows no more than one.`,
          citation: CITE.noMinimumAggregate,
        });
      }
    }

    // --- Rule 4: second apron cannot send out cash (same post-trade test) ---
    const sendsCash = (trade.cash ?? []).some(
      (mv) => mv.from === teamId && mv.amount > 0,
    );
    if (sendsCash) {
      rows.add("I");
      checks.push({
        ruleId: overSecondApronAfter
          ? "second_apron_no_cash_out"
          : "hard_cap_second_apron_cash",
        ok: !overSecondApronAfter,
        teamId,
        reason: overSecondApronAfter
          ? `${teamId} pays cash and would finish over the second apron, which row I forbids.`
          : `${teamId} pays cash while staying at or below the second apron (${fmt(post)} ≤ ${fmt(c.secondApron)}) — legal, but row I hard-caps it at the second apron for the season.`,
        citation: CITE.secondApronCash,
      });
    }

    // --- Hard caps, and the §2(e)(2)(ii) Subsequent-Salary-Cap-Year test ---
    // Rows A and B are not among rows E–J: they bind the trade's own year only.
    const rowsEJ = new Set<HardCapRow>([...rows].filter((r) => r !== "A" && r !== "B"));
    for (const row of rows) {
      const nextYearToo = window != null && rowsEJ.has(row);
      hardCaps.push({
        teamId,
        row,
        level: ROW_LEVEL[row],
        leagueYears: nextYearToo ? [c.leagueYear, window.subsequentYear] : [c.leagueYear],
        citation: nextYearToo ? CITE.subsequentYearHardCap : ROW_CITE[row],
      });
    }
    if (window && rowsEJ.size > 0) {
      // (A): the team's Apron Team Salary for the Subsequent Salary Cap Year,
      // right after the trade, may not exceed the tightest apron it engaged.
      // §2(e)(3)(ii) takes that year's aprons at THIS year's amounts — the
      // real ones aren't set until July. (B), the cap itself, binds at the
      // Subsequent year's real apron and is reported in `hardCaps`.
      const firstApronRow = rowsEJ.has("E") || rowsEJ.has("F");
      const line = firstApronRow ? c.firstApron : c.secondApron;
      const lineName = firstApronRow ? "first" : "second";
      const engaged = [...rowsEJ].sort().join(", ");
      const nextPost = postTradeApronSalaryFor(data, teamId, trade, {
        ...c,
        leagueYear: window.subsequentYear,
      });
      const ok = nextPost <= line + EPSILON;
      checks.push({
        ruleId: firstApronRow ? "subsequent_year_first_apron" : "subsequent_year_second_apron",
        ok,
        teamId,
        reason: ok
          ? `${teamId} makes a row ${engaged} trade after the Regular Season, so it is hard-capped at the ${lineName} apron through ${window.subsequentYear} too; its ${window.subsequentYear} Apron Team Salary after the trade is ${fmt(nextPost)}, within ${fmt(line)}.`
          : `${teamId} makes a row ${engaged} trade after the Regular Season, which also binds ${window.subsequentYear}: its ${window.subsequentYear} Apron Team Salary after the trade would be ${fmt(nextPost)}, ${fmt(nextPost - line)} over the ${lineName} apron (${fmt(line)}, this year's amount until next year's is set).`,
        citation: CITE.subsequentYearTest,
      });
    }

    // --- Rule 5: trade eligibility (restricted / recently-acquired) ---
    const outgoingMoves = trade.players.filter((p) => p.from === teamId);
    for (const mv of outgoingMoves) {
      const oc = findContract(data, mv.playerId);
      if (oc && !tradeableOn(oc, trade.date)) {
        checks.push({
          ruleId: "trade_eligibility",
          ok: false,
          teamId,
          reason: `${oc.playerName} cannot be traded${trade.date ? ` on ${shortDate(trade.date)}` : ""} — ${oc.restriction}`,
          citation: oc.restrictionCite ?? CITE.eligibility,
        });
      }
      // A matched offer sheet: for a year, nobody may trade him to the team
      // whose sheet was matched, even with his consent (Art. XI §5(j)).
      if (oc?.notTradeableTo === mv.to && (!oc.notTradeableToUntil || !trade.date || trade.date < oc.notTradeableToUntil)) {
        checks.push({
          ruleId: "trade_eligibility",
          ok: false,
          teamId,
          reason: `${oc.playerName} cannot be traded to ${mv.to}: his offer sheet from ${mv.to} was matched, and for a year he can't go there.`,
          citation: "2023 CBA Art. XI §5(j)",
        });
      }
    }
    // A recently-acquired ("frozen") player may still be traded: alone,
    // matched one-for-one, or as a salary dump. He may NOT have his salary
    // COMBINED with another outgoing salary to match an incoming player.
    if (!frozenFits && !pieces) {
      const held = outgoingContracts.filter((_, i) => frozen[i]);
      const names = held.map((k) => (k.aggregateFrom ? `${k.playerName} (until ${shortDate(k.aggregateFrom)})` : k.playerName)).join(", ");
      checks.push({
        ruleId: "no_aggregate",
        ok: false,
        teamId,
        reason: `${names} ${
          held.length > 1 ? "were" : "was"
        } acquired by trade within the last two months and can't be combined with other salaries yet — this trade would need that salary to match an incoming player.`,
        citation: CITE.noAggregate,
      });
    }
  }

  const violations = checks.filter((c) => !c.ok);
  return {
    legal: violations.length === 0,
    hardCaps,
    teams,
    violations,
    checks,
  };
}
