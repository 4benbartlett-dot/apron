/*
 * Who can sign a player released this season from a contract above the
 * mid-level: all thirty teams, sorted by the reason. The bars are the ones the
 * signing sheet uses (`signingBars`), and what a team could pay is the same
 * `spendingPower` call, held under the first apron because signing him caps
 * the team there (Art. VII §2(e)(4), row D).
 */

import { apronTeamSalary, spendingPower, teamSalary } from "@apron/cba-engine";
import { PENDING_TRADES } from "@apron/data";
import {
  BASE_CONTRACTS,
  C,
  SIM_DATE,
  TEAM_IDS,
  YEAR,
  boardFirstYear,
  currentSalary,
  exceptionClock,
  feedStateOf,
  freeAgentsOf,
  holdsByTeam,
  isRowDSigning,
  leagueData,
  mechanismReach,
  normName,
  rosterLimitOn,
  rosterOf,
  signableFrom,
  taxpayerMidLevelUses,
  type FreeAgent,
  type Move,
} from "@/lib/league";
import { signingBars, type SigningBar } from "@/lib/released";

export interface BuyoutTeam {
  team: string;
  apron: number;
  /** Under the first apron by this much; negative when over it. */
  room: number;
}
export interface BuyoutMarket {
  can: (BuyoutTeam & { offer: number; via: string; rosterFull: boolean })[];
  /** Signed someone with the taxpayer mid-level: barred at any payroll. */
  usedTaxpayer: (BuyoutTeam & { player: string })[];
  over: BuyoutTeam[];
  /** Under the line, but not by a minimum contract signed today. */
  tight: BuyoutTeam[];
  /** What a veteran's one-year minimum signed today adds to a payroll. */
  minimumCharge: number;
}

/** The sheet a signing is judged against: the league's, or the board's. */
export interface SheetView {
  moves: Move[];
  /** Signed salary, without holds. */
  salaryOf: (team: string) => number;
  apronOf: (team: string) => number;
  holdsOf: (team: string) => number;
  hardCapOf: (team: string) => number;
  rosterSize: (team: string) => number;
}

export interface MarketTeam extends BuyoutTeam {
  /** Every rule that stops it. Empty when none does. */
  bars: SigningBar[];
  /** No rule stops it, but a minimum contract would put it over its hard cap. */
  overHardCap: boolean;
  /** The most it could pay him this season, or 0 for a minimum contract. */
  offer: number;
  via: string;
  rosterFull: boolean;
}

/** What a minimum contract signed today would add to a team's payroll. */
export const minimumChargeFor = (playerId: string, yearsOfService: number, on?: string): number =>
  boardFirstYear(playerId, C.minimumSalaries[Math.min(10, Math.max(0, Math.floor(yearsOfService)))]!, 1, "minimum", on).booked;

/** All thirty teams and one free agent none of them has rights to: which can
 * sign him, for how much, and what stops the rest. */
export function signingMarket(
  fa: Pick<FreeAgent, "playerId" | "playerName" | "priorTeam" | "terminated"> & { yearsOfService: number },
  sheet: SheetView,
): MarketTeam[] {
  const charge = minimumChargeFor(fa.playerId, fa.yearsOfService, signableFrom(fa));
  const least = C.minimumSalaries[Math.min(10, Math.max(0, Math.floor(fa.yearsOfService)))]!;
  const rowD = isRowDSigning(fa);
  return TEAM_IDS.map((team) => {
    const apron = sheet.apronOf(team);
    // Row D holds him under the first apron, which rules out the taxpayer
    // mid-level: it needs the team to finish over it.
    const line = Math.min(sheet.hardCapOf(team), rowD ? C.firstApron : Infinity);
    const power = spendingPower(sheet.salaryOf(team) + sheet.holdsOf(team), C, {
      apronSalary: apron,
      roomTeam: feedStateOf(team).roomTeam,
      ...exceptionClock(sheet.moves, team),
    });
    const best = power.mechanisms
      .filter((m) => m.id !== "minimum")
      .map((m) => ({ offer: mechanismReach(m, apron, line), via: m.label }))
      .sort((a, b) => b.offer - a.offer)[0];
    const more = best && best.offer > least;
    return {
      team,
      apron,
      room: C.firstApron - apron,
      bars: signingBars(fa, team, apron + charge, sheet.moves),
      overHardCap: apron + charge > sheet.hardCapOf(team) + 1,
      offer: more ? best.offer : 0,
      via: more ? best.via : "Minimum contract",
      rosterFull: sheet.rosterSize(team) >= rosterLimitOn(),
    };
  });
}

/** Buyouts whose give-back was reported, for scale. */
export const REPORTED_BUYOUTS: { player: string; when: string; gaveBack: string; of: string; source: string }[] = [
  {
    player: "Kyle Lowry",
    when: "Feb. 2024",
    gaveBack: "$1.1M",
    of: "$29.7M",
    source: "https://www.hoopsrumors.com/2024/02/hoops-rumors-glossary-buyouts-4.html",
  },
  {
    player: "Kentavious Caldwell-Pope",
    when: "Jul. 2026",
    gaveBack: "$3.9M",
    of: "$21.6M",
    source: "https://www.hoopsrumors.com/2026/07/contract-details-kcp-tonje-phillips-ingram-bufkin.html",
  },
  {
    player: "Klay Thompson",
    when: "Aug. 2026",
    gaveBack: "$9.8M",
    of: "$17.5M",
    source: "https://www.hoopsrumors.com/2026/08/klay-thompson-to-sign-two-year-deal-with-heat.html",
  },
];
export const REPORTED_BUYOUTS_NOTE =
  "Lowry's and Caldwell-Pope's were what a minimum contract would pay them, to the dollar. Thompson had a two-year, $11.5M deal waiting in Miami.";

let cached: BuyoutMarket | undefined;
export function buyoutMarket(): BuyoutMarket {
  if (cached) return cached;
  const data = leagueData(BASE_CONTRACTS);
  const holds = holdsByTeam(
    freeAgentsOf(BASE_CONTRACTS).filter((f) => !feedStateOf(f.priorTeam).forcedRenounced.has(f.playerName.toLowerCase())),
  );
  const uses = taxpayerMidLevelUses();
  // Ten or more years of service, the case for nearly everyone who made this
  // much: the team is charged the two-year minimum, for the days left.
  const anyone = {
    playerId: veteranId(),
    playerName: "He",
    priorTeam: "",
    yearsOfService: 10,
    terminated: { on: SIM_DATE, salary: C.nonTaxpayerMLE + 1_000_000 },
  };
  const out: BuyoutMarket = { can: [], usedTaxpayer: [], over: [], tight: [], minimumCharge: minimumChargeFor(anyone.playerId, 10, signableFrom(anyone)) };
  for (const t of signingMarket(anyone, {
    moves: [],
    salaryOf: (team) => teamSalary(data, team, YEAR),
    apronOf: (team) => apronTeamSalary(data, team, C),
    holdsOf: (team) => holds[team] ?? 0,
    hardCapOf: (team) => feedStateOf(team).hardCap,
    rosterSize: (team) => rosterOf(BASE_CONTRACTS, team).length,
  })) {
    const { bars, team, apron, room, offer, via, rosterFull } = t;
    if (bars[0]?.rule === "taxpayer-mid-level-bar") out.usedTaxpayer.push({ team, apron, room, player: uses[team]?.player ?? "a player" });
    else if (bars.length) (room < 0 ? out.over : out.tight).push({ team, apron, room });
    else out.can.push({ team, apron, room, offer, via, rosterFull });
  }
  out.can.sort((a, b) => b.offer - a.offer || b.room - a.room);
  for (const list of [out.usedTaxpayer, out.over, out.tight]) list.sort((a, b) => b.apron - a.apron);
  return (cached = out);
}

/** Any player with ten seasons behind him; the charge is the same for all. */
const veteranId = () => BASE_CONTRACTS.find((c) => normName(c.playerName) === "draymond green")?.playerId ?? "greendr01";

/** Draymond Green, if Golden State's trade of him to Washington goes through
 * and Washington lets him go: what each of the two teams would be told. Null
 * once he is no longer theirs to buy out. */
export function greenCase(): { salary: number; pending: boolean; warriors: string[]; rerouted: { warriors: string[]; washington: string[] }; washington: string } | null {
  const c = BASE_CONTRACTS.find((x) => normName(x.playerName) === "draymond green" && !x.deadMoney);
  if (!c) return null;
  const pending = PENDING_TRADES.some((p) => p.players.includes("Draymond Green") && p.teams.includes("WAS"));
  if (!(pending && c.teamId === "GSW") && c.teamId !== "WAS") return null;
  const salary = currentSalary(c);
  const fa: Pick<FreeAgent, "playerId" | "playerName" | "priorTeam" | "terminated"> = {
    playerId: c.playerId,
    playerName: c.playerName,
    priorTeam: "WAS",
    terminated: { on: SIM_DATE, salary },
  };
  const moves: Move[] = pending ? [{ kind: "trade", label: "", players: [{ playerId: c.playerId, to: "WAS" }] }] : [];
  const say = (bars: SigningBar[]) => bars.map((b) => `${b.text} (${b.cite})`);
  // Washington sends him on and the third team lets him go: §8(h) then names
  // Washington. Any third team gives the same answer.
  const on: Move[] = [...moves, { kind: "trade", label: "", players: [{ playerId: c.playerId, to: "CHA" }] }];
  const later = { ...fa, priorTeam: "CHA" };
  return {
    salary,
    pending,
    warriors: say(signingBars(fa, "GSW", 0, moves)),
    rerouted: { warriors: say(signingBars(later, "GSW", 0, on)), washington: say(signingBars(later, "WAS", 0, on)) },
    washington: "WAS",
  };
}
