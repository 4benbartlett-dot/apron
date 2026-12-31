/*
 * Players let go during the season, and who can sign them.
 *
 * On Dec 29, 2026 Washington agreed to take Draymond Green from Golden State,
 * and the question was where he could go if the Wizards bought him out. Three
 * parts of Article VII answer it, and each is about the team as much as the
 * player:
 *
 *   §2(e)(4), row D. He made more than the mid-level, so a team over the first
 *     apron can't sign him, and one that does is capped there.
 *   §2(e)(2)(iii)(B). A team that has used its taxpayer mid-level can't make a
 *     row D signing at all. Houston isn't one: Marcus Smart's contract is a
 *     small part of its full mid-level, which only becomes the taxpayer one if
 *     it goes over the first apron (§6(f)(5)). The board said otherwise for
 *     part of Dec 30, 2026.
 *   §8(h), §7(d)(5)(ii), §7(d)(6)(iii)(B). The team that traded him to the
 *     team that let him go, bought him out, or stretched him can't have him
 *     back for a time.
 */

import { TRANSACTIONS, getLeagueData } from "@apron/data";
import { WAIVER_DAYS, shortDate, type Contract } from "@apron/cba-engine";
import {
  BASE_CONTRACTS,
  C,
  SIM_DATE,
  YEAR,
  applyMove,
  contractWhenReleased,
  currentSalary,
  experienceOf,
  freeAgentsOf,
  isRowDSigning,
  isoPlusDays,
  isoPlusMonths,
  normName,
  releasesOf,
  taxpayerMidLevelUses,
  teamNickname,
  type FreeAgent,
  type Move,
} from "@/lib/league";
import { feedIso } from "@/lib/feedDate";

const fmtM = (n: number) => `$${(n / 1_000_000).toFixed(1)}M`;

/** The July 1 after a contract's last season. */
const julyAfter = (c: Contract | undefined): string => {
  const last = c?.years.filter((y) => y.salary > 0).map((y) => y.leagueYear).sort().at(-1) ?? YEAR;
  return `${Number(last.slice(0, 4)) + 1}-07-01`;
};

export interface BoardRelease {
  playerId: string;
  team: string;
  /** His contract as it stood when he was waived. */
  contract: Contract;
  stretched: boolean;
  /** He gave money back to be let go. */
  boughtOut: boolean;
}

/** Players waived on the board and still unsigned at the end of the ledger. */
export function boardReleases(moves: readonly Move[], base: Contract[] = BASE_CONTRACTS): BoardRelease[] {
  if (!moves.some((m) => m.kind === "waive")) return [];
  const out = new Map<string, BoardRelease>();
  let cs = base;
  for (const m of moves) {
    if (m.kind === "waive") {
      const c = cs.find((x) => x.playerId === m.playerId && !x.deadMoney);
      if (c) out.set(m.playerId, { playerId: m.playerId, team: c.teamId, contract: c, stretched: !!m.stretch, boughtOut: !!m.buyout });
    } else if (m.kind === "sign") out.delete(m.playerId);
    cs = applyMove(cs, m);
  }
  return [...out.values()];
}

/** The same players as free agents. A waiver ends Bird rights and leaves no
 * hold, so any team can sign one that the rules below don't stop. */
export function freeAgentsWaivedOnBoard(moves: readonly Move[], today: string = SIM_DATE): FreeAgent[] {
  return boardReleases(moves).map((r) => ({
    playerId: r.playerId,
    playerName: r.contract.playerName,
    priorTeam: r.team,
    lastSalary: currentSalary(r.contract),
    hold: 0,
    yearsOfService: experienceOf(r.playerId),
    birdStatus: "non_bird",
    faType: "UFA",
    renounced: true,
    terminated: { on: today, salary: currentSalary(r.contract) },
  }));
}

/** Everyone a team could sign: the feed's free agents and the board's. */
export function allFreeAgents(contracts: Contract[], moves: readonly Move[]): FreeAgent[] {
  const feed = freeAgentsOf(contracts);
  const have = new Set(feed.map((f) => f.playerId));
  const board = freeAgentsWaivedOnBoard(moves).filter((f) => !have.has(f.playerId));
  return board.length ? [...feed, ...board].sort((a, b) => b.lastSalary - a.lastSalary) : feed;
}

export interface SigningBar {
  /** The entry in the rules index that explains it. */
  rule: "taxpayer-mid-level-bar" | "waived-player-signing" | "no-return";
  cite: string;
  text: string;
  /** The same in a few words, for a list of thirty teams. */
  short: string;
  /** Row D's payroll test. A smaller salary, or a lower payroll, clears it;
   * nothing a team does this season clears the others. */
  payroll?: true;
}

/**
 * Every reason `team` can't sign this free agent that isn't about how it would
 * pay him. `apronAfter` is the team's apron salary with him on the books.
 */
export function signingBars(
  fa: Pick<FreeAgent, "playerId" | "playerName" | "priorTeam" | "terminated">,
  team: string,
  apronAfter: number,
  moves: readonly Move[] = [],
  today: string = SIM_DATE,
): SigningBar[] {
  const bars: SigningBar[] = [];

  if (isRowDSigning(fa, today)) {
    const paid = `${fa.playerName} was released from a contract paying ${fmtM(fa.terminated!.salary)}, more than the ${fmtM(C.nonTaxpayerMLE)} mid-level`;
    const used = taxpayerMidLevelUses(moves)[team];
    if (used && used.on <= today) {
      bars.push({
        rule: "taxpayer-mid-level-bar",
        cite: "Art. VII §2(e)(2)(iii)(B)",
        text: `${paid}. The ${teamNickname(team)} signed ${used.player ?? "a player"} with the taxpayer mid-level this season, and a team that has used it can't sign a player like that, whatever its payroll.`,
        short: `Used its taxpayer mid-level${used.player ? ` on ${used.player}` : ""}`,
      });
    } else if (apronAfter > C.firstApron + 1) {
      bars.push({
        rule: "waived-player-signing",
        cite: "Art. VII §2(e)(4), row D",
        text: `${paid}. Only a team that stays under the first apron can sign him, and this would put the ${teamNickname(team)} at ${fmtM(apronAfter)}, over the ${fmtM(C.firstApron)} line.`,
        short: "Would finish over the first apron",
        payroll: true,
      });
    }
  }

  const until = noReturnUntil(fa, team, moves);
  if (until && until.date > today) bars.push({ rule: "no-return", cite: until.cite, text: until.text, short: until.short });
  return bars;
}

/** The day a team can sign a player it traded away, bought out or stretched. */
function noReturnUntil(
  fa: Pick<FreeAgent, "playerId" | "playerName" | "priorTeam">,
  team: string,
  moves: readonly Move[],
): { date: string; cite: string; text: string; short: string } | null {
  const k = normName(fa.playerName);
  const name = `The ${teamNickname(team)}`;
  const onBoard = boardReleases(moves).find((r) => r.playerId === fa.playerId);
  // The base sheet's row covers a contract the feed never saw released on its
  // own: Sacramento's with DeRozan, whom Denver had signed by then.
  const contractWith = (t: string) =>
    (onBoard?.team === t ? onBoard.contract : undefined) ?? contractWhenReleased(k, t) ?? getLeagueData().contracts.find((c) => c.playerId === fa.playerId);
  const found: { date: string; cite: string; text: string; short: string }[] = [];

  const own = releasesOf(k).find((r) => r.team === team);
  const boughtOutOn = own?.buyout ? own.date : onBoard?.team === team && onBoard.boughtOut ? SIM_DATE : null;
  if (boughtOutOn) {
    const year = isoPlusMonths(isoPlusDays(boughtOutOn, WAIVER_DAYS), 12);
    const july = julyAfter(contractWith(team));
    const date = year > july ? year : july;
    found.push({
      date,
      cite: "Art. VII §7(d)(5)(ii)",
      text: `${name} bought ${fa.playerName} out on ${shortDate(boughtOutOn)}, so they can't sign him again until ${shortDate(date)}.`,
      short: `Bought him out: not until ${shortDate(date)}`,
    });
  }
  if (own?.stretched || (onBoard?.team === team && onBoard.stretched)) {
    const date = julyAfter(contractWith(team));
    found.push({
      date,
      cite: "Art. VII §7(d)(6)(iii)(B)",
      text: `${name} stretched ${fa.playerName}'s salary when they waived him, so they can't sign him again until ${shortDate(date)}, after the last season of that contract.`,
      short: `Stretched his salary: not until ${shortDate(date)}`,
    });
  }

  // §8(h) names the team that sent him to the team that waived him, not one
  // further back. The feed starts in June, so a trade before that isn't seen.
  const traded = lastTradeTo(fa, k, moves);
  if (traded?.from === team) {
    const year = isoPlusMonths(traded.on, 12);
    const july = julyAfter(contractWith(fa.priorTeam));
    const date = year < july ? year : july;
    found.push({
      date,
      cite: "Art. VII §8(h)",
      text: `${name} traded ${fa.playerName} to the ${teamNickname(fa.priorTeam)}, who waived him. They can't sign him until ${shortDate(date)}.`,
      short: `Traded him to the ${teamNickname(fa.priorTeam)}: not until ${shortDate(date)}`,
    });
  }
  return found.sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

/** The trade that brought him to the team that let him go. */
function lastTradeTo(
  fa: Pick<FreeAgent, "playerId" | "priorTeam">,
  k: string,
  moves: readonly Move[],
): { from: string; on: string } | null {
  let cs = BASE_CONTRACTS;
  let hit: { from: string; on: string } | null = null;
  for (const m of moves) {
    if (m.kind === "trade") {
      const to = m.players.find((p) => p.playerId === fa.playerId)?.to;
      const from = cs.find((c) => c.playerId === fa.playerId && !c.deadMoney)?.teamId;
      if (to && from && from !== to) hit = to === fa.priorTeam ? { from, on: SIM_DATE } : null;
    }
    cs = applyMove(cs, m);
  }
  if (hit) return hit;
  for (const t of TRANSACTIONS) {
    if (t.type !== "Trade" || normName(t.player) !== k) continue;
    const to = t.detail.match(/Traded to [^(]*\(([A-Za-z]{2,4})\)/)?.[1]?.toUpperCase();
    const from = t.detail.match(/from [^(]*\(([A-Za-z]{2,4})\)/)?.[1]?.toUpperCase();
    const std = (code?: string) => (code === "LA" ? "LAC" : code);
    // Newest first: only his last trade can have brought him there.
    return std(to) === fa.priorTeam && from ? { from: std(from)!, on: feedIso(t.date) } : null;
  }
  return null;
}
