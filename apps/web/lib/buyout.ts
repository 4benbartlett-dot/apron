/*
 * Who can sign a player released this season from a contract above the
 * mid-level: all thirty teams, sorted by the reason. The bars are the ones the
 * signing sheet uses (`signingBars`), and what a team could pay is the same
 * `spendingPower` call, held under the first apron because signing him caps
 * the team there (Art. VII §2(e)(4), row D).
 */

import { apronTeamSalary, spendingPower } from "@apron/cba-engine";
import { PENDING_TRADES } from "@apron/data";
import {
  BASE_CONTRACTS,
  C,
  SIM_DATE,
  TEAM_IDS,
  boardFirstYear,
  currentSalary,
  exceptionClock,
  feedStateOf,
  freeAgentsOf,
  holdsByTeam,
  leagueData,
  mechanismReach,
  normName,
  rosterLimitOn,
  rosterOf,
  taxpayerMidLevelUses,
  type FreeAgent,
  type Move,
} from "@/lib/league";
import { signingBars } from "@/lib/released";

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

const ANYONE = { playerId: "", playerName: "He", priorTeam: "" };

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
  const minimumCharge = boardFirstYear(veteranId(), C.minimumSalaries[10]!, 1, "minimum").booked;
  const fa = { ...ANYONE, terminated: { on: SIM_DATE, salary: C.nonTaxpayerMLE + 1_000_000 } };
  const out: BuyoutMarket = { can: [], usedTaxpayer: [], over: [], tight: [], minimumCharge };
  for (const team of TEAM_IDS) {
    const apron = apronTeamSalary(data, team, C);
    const row = { team, apron, room: C.firstApron - apron };
    const bar = signingBars(fa, team, apron + minimumCharge)[0];
    if (bar?.rule === "taxpayer-mid-level-bar") out.usedTaxpayer.push({ ...row, player: uses[team]?.player ?? "a player" });
    else if (bar) (row.room < 0 ? out.over : out.tight).push(row);
    else {
      const feed = feedStateOf(team);
      const power = spendingPower(apron + (holds[team] ?? 0), C, { apronSalary: apron, roomTeam: feed.roomTeam, ...exceptionClock([], team) });
      const best = power.mechanisms
        .filter((m) => m.id !== "minimum")
        // Row D holds him under the first apron, which rules out the taxpayer
        // mid-level: it needs the team to finish over it.
        .map((m) => ({ offer: mechanismReach(m, apron, Math.min(feed.hardCap, C.firstApron)), via: m.label }))
        .sort((a, b) => b.offer - a.offer)[0];
      const more = best && best.offer > C.minimumSalaries[10]!;
      out.can.push({ ...row, offer: more ? best.offer : 0, via: more ? best.via : "Minimum contract", rosterFull: rosterOf(BASE_CONTRACTS, team).length >= rosterLimitOn() });
    }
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
export function greenCase(): { salary: number; pending: boolean; warriors: string[]; washington: string } | null {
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
  return { salary, pending, warriors: signingBars(fa, "GSW", 0, moves).map((b) => `${b.text} (${b.cite})`), washington: "WAS" };
}
