import { describe, it, expect } from "vitest";
import { ASSIGNMENT_EXCEPTIONS, assignmentCharge, remainingSeasons, tradeableOn, validateTrade, type Contract } from "@apron/cba-engine";
import {
  BASE_CONTRACTS,
  C,
  TEAM_IDS,
  TRADE_DEADLINE,
  YEAR,
  assignmentSlots,
  consumedFor,
  currentSalary,
  feedStateOf,
  fitExceptionPlan,
  judgeWithExceptions,
  leagueData,
  rosterOf,
  sessionHardCaps,
  tpeLedger,
  type Move,
} from "@/lib/league";
import { biAnnualBarFor } from "@apron/data";
import { sanitizeMoves } from "@/lib/moveGuard";
import { encodeTradeParam, summarizeTrade } from "@/lib/trade-share";
import { baseHolds, ruleOnBaseTrade } from "@/lib/verdict";

// Art. VII §6(d)(1), §6(e)(1), §6(g)(1): the bi-annual, the non-taxpayer
// mid-level and the room mid-level can each "sign and/or acquire by
// assignment" a contract. On Dec 4, 2026 Eric Pincus (Bleacher Report) drew
// up a four-team Lakers trade that used it twice: Bronny James to Chicago
// "via the Bulls' room mid-level exception", Jaden Hardy to Brooklyn "via a
// mid-level exception", no player back to the Lakers from either. The board
// knew matching and traded-player exceptions, and blocked both legs:
// "CHI can take back at most $0.25M for $0.00M sent out".

const DATA = leagueData(BASE_CONTRACTS);
const HOLDS = baseHolds();
const slots = (team: string, moves: Move[] = [], date = TRADE_DEADLINE) => assignmentSlots(DATA, team, moves, HOLDS[team] ?? 0, date);
const byName = (name: string) => BASE_CONTRACTS.find((c) => c.playerName === name && !c.deadMoney);

/** A player `team` could take for nothing into `exception` on deadline day:
 * free to move, inside the size and the term, and leaving the team under any
 * line it answers to. */
function oneFor(team: string, exception: keyof typeof ASSIGNMENT_EXCEPTIONS, available: number): Contract | undefined {
  const spec = ASSIGNMENT_EXCEPTIONS[exception];
  const room = Math.min(feedStateOf(team).hardCap, spec.row ? C.firstApron : Infinity);
  const payroll = validateTrade(DATA, { teams: [team], players: [], date: TRADE_DEADLINE }, C).teams[0]!.preTradeSalary;
  return TEAM_IDS.filter((t) => t !== team)
    .flatMap((t) => rosterOf(BASE_CONTRACTS, t))
    .find(
      (k) =>
        !k.twoWay &&
        tradeableOn(k, TRADE_DEADLINE) &&
        currentSalary(k) > 1_000_000 &&
        assignmentCharge(k, C) <= available &&
        remainingSeasons(k, YEAR) <= spec.maxRemainingSeasons &&
        payroll + assignmentCharge(k, C) + 3_000_000 < room,
    );
}

describe("the four-team Lakers trade of Dec 4, 2026", () => {
  // Data-dated. If one of these six is traded or waived for real, or Chicago
  // or Brooklyn spends its room mid-level, this trade stops being the case:
  // drop it and let the rule's own tests below stand.
  const legs: [string, string][] = [
    ["Derrick Jones Jr.", "LAL"],
    ["Brook Lopez", "LAL"],
    ["Cameron Carr", "LAC"],
    ["Adou Thiero", "LAC"],
    ["Bronny James", "CHI"],
    ["Jaden Hardy", "BKN"],
  ];
  const players = legs.map(([name, to]) => {
    const k = byName(name)!;
    return { playerId: k.playerId, from: k.teamId, to };
  });
  const picks = [
    { id: "ATL|2028|2", from: "BKN", to: "LAC" },
    { id: "DEN|2031|2", from: "CHI", to: "LAC" },
    { id: "WAS|2032|2", from: "LAL", to: "LAC" },
    { id: "WAS|2031|2", from: "LAL", to: "CHI" },
    { id: "DAL|2028|2", from: "LAC", to: "BKN" },
  ];
  const teams = ["LAL", "LAC", "CHI", "BKN"];
  // As he wrote it: the Lakers send $3.5 million to Chicago and $4.2 million
  // to Brooklyn, the Clippers $4.2 million to Brooklyn.
  const cash = [
    { from: "LAL", to: "CHI", amount: 3_500_000 },
    { from: "LAL", to: "BKN", amount: 4_200_000 },
    { from: "LAC", to: "BKN", amount: 4_200_000 },
  ];

  it("is blocked twice if all a team can do is match", () => {
    const v = validateTrade(DATA, { teams, players, capHolds: HOLDS, date: TRADE_DEADLINE }, C);
    expect(v.violations.map((x) => `${x.teamId} ${x.ruleId}`).sort()).toEqual(["BKN salary_matching", "CHI salary_matching"]);
  });

  it("is legal on deadline day, each of those legs by the room mid-level he named", () => {
    for (const withCash of [false, true]) {
      const r = ruleOnBaseTrade({ teams, players, picks, date: TRADE_DEADLINE, ...(withCash ? { cash } : {}) });
      expect(r.verdict.violations.map((x) => x.reason)).toEqual([]);
      expect(r.legal).toBe(true);
      const use = r.trade.exceptionUse!;
      expect(use.CHI).toMatchObject({ exception: "room_mle", playerIds: [byName("Bronny James")!.playerId], available: C.roomMLE });
      expect(use.BKN).toMatchObject({ exception: "room_mle", playerIds: [byName("Jaden Hardy")!.playerId], available: C.roomMLE });
      // The room mid-level sets no hard cap, and the Lakers' legs still match.
      expect(r.verdict.hardCaps.filter((h) => h.teamId === "CHI" || h.teamId === "BKN")).toEqual([]);
      expect(r.verdict.teams.find((t) => t.teamId === "CHI")!.exceptionAbsorbed).toBe(currentSalary(byName("Bronny James")!));
    }
  });

  it("says so on the card made from its link", () => {
    const s = summarizeTrade(encodeTradeParam(teams, players, picks, [], "deadline"))!;
    expect(s.legal).toBe(true);
    expect(s.perTeam.find((t) => t.team === "CHI")!.rule).toMatch(/^room mid-level exception takes the full \$2\.3M — no matching needed$/);
    expect(s.perTeam.find((t) => t.team === "BKN")!.rule).toMatch(/^room mid-level exception takes the full \$6\.0M/);
  });
});

describe("which exception a team can take a contract into", () => {
  it("is sized by what the team has left, and a room team has the room mid-level and nothing else", () => {
    for (const team of TEAM_IDS) {
      const feed = feedStateOf(team);
      const have = slots(team);
      for (const s of have) {
        expect(s.available, `${team} ${s.exception}`).toBeGreaterThan(0);
        const full = { ntmle: C.nonTaxpayerMLE, room_mle: C.roomMLE, bae: C.biAnnualException }[s.exception];
        expect(s.available, `${team} ${s.exception}`).toBe(full - (feed.consumed[s.exception] ?? 0));
      }
      if (feed.roomTeam) expect(have.every((s) => s.exception === "room_mle"), team).toBe(true);
      // Art. VII §2(e)(2)(iii)(B): a team that signed a player with the
      // taxpayer mid-level makes no row A or B transaction.
      if (feed.consumed.tpmle) expect(have, team).toEqual([]);
      // §6(d)(3): used last season, so there is none to use this season.
      if (biAnnualBarFor(team, YEAR)) expect(have.map((s) => s.exception), team).not.toContain("bae");
    }
    // The Lakers spent all of their room mid-level in July.
    expect(slots("LAL")).toEqual([]);
    expect(slots("CHI")).toEqual([{ exception: "room_mle", available: C.roomMLE }]);
  });

  it("is none once the Regular Season is over: each expires at the team's last game", () => {
    expect(slots("CHI", [], C.calendar!.capYearEnd)).toEqual([]);
  });

  it("takes the cheapest set of whole contracts that brings the rest inside matching", () => {
    const k = (id: string, salary: number, seasons = 1): Contract => ({
      playerId: id,
      playerName: id,
      teamId: "LAL",
      years: ["2026-27", "2027-28", "2028-29", "2029-30"].slice(0, seasons).map((leagueYear) => ({ leagueYear, salary, guarantee: "full" as const })),
    });
    const team = { teamId: "CHI", incomingSalary: 14_000_000, maxIncomingAllowed: 9_000_000, postTradeSalary: 180_000_000 };
    const arriving = [k("a", 8_000_000), k("b", 6_000_000)];
    const room = [{ exception: "room_mle" as const, available: C.roomMLE }];
    // Either would do; the $6 million one costs less of the exception.
    expect(fitExceptionPlan([team], () => arriving, () => room)!.CHI).toEqual({ exception: "room_mle", playerIds: ["b"], available: C.roomMLE, charged: 6_000_000 });
    // Not half a player: $10 million does not go into $9.366 million.
    expect(fitExceptionPlan([{ ...team, incomingSalary: 10_000_000, maxIncomingAllowed: 250_000 }], () => [k("c", 10_000_000)], () => room)).toBeUndefined();
    // Four seasons left is one too many for the room mid-level, and fine for the non-taxpayer one.
    const long = [k("d", 6_000_000, 4)];
    const short = { ...team, incomingSalary: 6_000_000, maxIncomingAllowed: 250_000 };
    expect(fitExceptionPlan([short], () => long, () => room)).toBeUndefined();
    expect(fitExceptionPlan([short], () => long, () => [{ exception: "ntmle" as const, available: C.nonTaxpayerMLE }])!.CHI!.exception).toBe("ntmle");
    // The non-taxpayer mid-level cannot leave the team over the first apron.
    expect(
      fitExceptionPlan([{ ...short, postTradeSalary: C.firstApron + 2 }], () => long, () => [{ exception: "ntmle" as const, available: C.nonTaxpayerMLE }]),
    ).toBeUndefined();
    // A leg a traded-player exception already covers is left alone.
    expect(fitExceptionPlan([{ ...short, tpeAbsorbed: 1 }], () => [k("e", 6_000_000)], () => room)).toBeUndefined();
  });
});

describe("on the board, a trade that used an exception is remembered", () => {
  const withMid = TEAM_IDS.find((t) => {
    const s = slots(t).find((x) => x.exception === "ntmle");
    return s != null && oneFor(t, "ntmle", s.available) != null;
  })!;
  const roomTeam = TEAM_IDS.find((t) => slots(t).some((x) => x.exception === "room_mle") && oneFor(t, "room_mle", slots(t)[0]!.available) != null)!;

  const stage = (team: string, k: Contract) => {
    const { trade, verdict } = judgeWithExceptions(
      DATA,
      { teams: [k.teamId, team], players: [{ playerId: k.playerId, from: k.teamId, to: team }], capHolds: HOLDS, date: TRADE_DEADLINE },
      [],
    );
    const move: Move = {
      kind: "trade",
      label: `Trade: ${k.playerName}`,
      players: [{ playerId: k.playerId, to: team }],
      exceptionUse: trade.exceptionUse as Extract<Move, { kind: "trade" }>["exceptionUse"],
      day: "deadline",
    };
    return { trade, verdict, move };
  };

  it("spends the exception: the next move sees that much less of it", () => {
    const before = slots(roomTeam)[0]!;
    const k = oneFor(roomTeam, "room_mle", before.available)!;
    const { verdict, move } = stage(roomTeam, k);
    expect(verdict.violations.filter((x) => x.teamId === roomTeam).map((x) => x.reason)).toEqual([]);
    expect(move.kind === "trade" && move.exceptionUse![roomTeam]!.charged).toBe(assignmentCharge(k, C));
    expect(consumedFor([move], roomTeam).room_mle).toBe((feedStateOf(roomTeam).consumed.room_mle ?? 0) + assignmentCharge(k, C));
    const after = slots(roomTeam, [move]);
    expect(after[0]?.available ?? 0).toBe(before.available - assignmentCharge(k, C) < 1_000 ? 0 : before.available - assignmentCharge(k, C));
    // And it survives a reload: the saved move loads with its exception.
    expect(sanitizeMoves(JSON.parse(JSON.stringify([move])))).toEqual([move]);
    // The room mid-level sets no hard cap of its own.
    expect(sessionHardCaps([move], BASE_CONTRACTS, TRADE_DEADLINE)[roomTeam]).toBeUndefined();
  });

  it("hard-caps the team at the first apron when it was the non-taxpayer mid-level: row B", () => {
    const k = oneFor(withMid, "ntmle", slots(withMid).find((x) => x.exception === "ntmle")!.available)!;
    const { trade, verdict, move } = stage(withMid, k);
    expect(verdict.violations.filter((x) => x.teamId === withMid).map((x) => x.reason)).toEqual([]);
    expect(trade.exceptionUse![withMid]!.exception).toBe("ntmle");
    expect(verdict.hardCaps).toContainEqual(expect.objectContaining({ teamId: withMid, row: "B", level: "first_apron" }));
    expect(sessionHardCaps([move], BASE_CONTRACTS, TRADE_DEADLINE)[withMid]).toBe(C.firstApron);
  });

  it("reaches for the bi-annual when it is all a team has, and hard-caps it at the first apron: row A", () => {
    // San Antonio: the whole non-taxpayer mid-level went to Tobias Harris, and
    // it holds no traded-player exception, which would be tried first.
    const team = TEAM_IDS.find((t) => {
      const s = slots(t);
      return s.length === 1 && s[0]!.exception === "bae" && !tpeLedger([])[t]?.length && oneFor(t, "bae", s[0]!.available) != null;
    })!;
    const k = oneFor(team, "bae", slots(team)[0]!.available)!;
    const { trade, verdict, move } = stage(team, k);
    expect(verdict.violations.filter((x) => x.teamId === team).map((x) => x.reason)).toEqual([]);
    expect(trade.exceptionUse![team]!.exception).toBe("bae");
    expect(verdict.hardCaps).toContainEqual(expect.objectContaining({ teamId: team, row: "A", level: "first_apron" }));
    expect(sessionHardCaps([move], BASE_CONTRACTS, TRADE_DEADLINE)[team]).toBe(C.firstApron);
    expect(slots(team, [move])[0]?.available ?? 0).toBeLessThan(slots(team)[0]!.available);
  });

  it("spends the non-taxpayer mid-level first: the bi-annual costs next season's too", () => {
    for (const team of TEAM_IDS) {
      const have = slots(team).map((s) => s.exception);
      if (have.includes("bae") && have.includes("ntmle")) expect(have, team).toEqual(["ntmle", "bae"]);
    }
  });

  it("a move saved before this existed still loads", () => {
    const old = [{ kind: "trade", label: "Trade: someone", players: [{ playerId: "x", to: "CHI" }] }];
    expect(sanitizeMoves(old)).toHaveLength(1);
    const bad = [{ kind: "trade", label: "Trade: someone", players: [{ playerId: "x", to: "CHI" }], exceptionUse: { CHI: { exception: "tpmle", playerIds: ["x"], available: 1, charged: 1 } } }];
    expect(sanitizeMoves(bad)).toHaveLength(0);
  });
});
