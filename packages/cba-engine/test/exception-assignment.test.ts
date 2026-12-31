import { describe, it, expect } from "vitest";
import { validateTrade, assignmentCharge, matchableIncoming, remainingSeasons, ASSIGNMENT_EXCEPTIONS } from "../src/trade";
import { SEASON_2026_27 as C } from "../src/constants/2026-27";
import { league } from "./_fixtures";
import type { Contract, Trade } from "../src/types";

// Art. VII §6(d)(1), §6(e)(1), §6(g)(1): since 2024-25 the bi-annual, the
// non-taxpayer mid-level and the room mid-level can each "sign and/or acquire
// by assignment". Eric Pincus's Dec 4, 2026 four-team Lakers trade (Bleacher
// Report) leaned on it twice: Bronny James to Chicago and Jaden Hardy to
// Brooklyn, nothing back, each into the room mid-level. The engine knew
// matching and traded-player exceptions only, and blocked both legs.

const YEARS = ["2026-27", "2027-28", "2028-29", "2029-30", "2030-31"];
function deal(playerId: string, teamId: string, salary: number, seasons = 1, extra: Partial<Contract> = {}): Contract {
  return {
    playerId,
    playerName: playerId,
    teamId,
    years: YEARS.slice(0, seasons).map((leagueYear) => ({ leagueYear, salary, guarantee: "full" as const })),
    ...extra,
  };
}

/** Chicago over the cap with its room mid-level whole; the Lakers sending one player for nothing. */
function setup(player: Contract, chi = 168_000_000) {
  return league([deal("CHI_FILLER", "CHI", chi), deal("LAL_FILLER", "LAL", 190_000_000), player], "2026-27");
}
const send = (playerId: string, use?: Trade["exceptionUse"], date = "2026-12-17"): Trade => ({
  teams: ["LAL", "CHI"],
  players: [{ playerId, from: "LAL", to: "CHI" }],
  date,
  ...(use ? { exceptionUse: use } : {}),
});
const failed = (v: ReturnType<typeof validateTrade>) => v.violations.map((x) => x.ruleId);

describe("a signing exception takes a contract by trade", () => {
  const bronny = deal("james", "LAL", 2_296_274, 2);

  it("with nothing sent back and no exception named, matching blocks it", () => {
    const v = validateTrade(setup(bronny), send("james"), C);
    expect(failed(v)).toEqual(["salary_matching"]);
  });

  it("the room mid-level takes him: no matching, no hard cap, and the salary still counts", () => {
    const v = validateTrade(setup(bronny), send("james", { CHI: { exception: "room_mle", playerIds: ["james"], available: C.roomMLE } }), C);
    expect(v.legal).toBe(true);
    const chi = v.teams.find((t) => t.teamId === "CHI")!;
    expect(chi.exceptionAbsorbed).toBe(2_296_274);
    expect(chi.exceptionUsed).toBe("room_mle");
    expect(matchableIncoming(chi)).toBe(0);
    expect(chi.postTradeSalary).toBe(168_000_000 + 2_296_274);
    expect(v.hardCaps).toEqual([]);
    expect(v.checks.find((k) => k.ruleId === "exception_absorption")!.citation).toMatch(/§6\(g\)\(1\)/);
  });

  it("is held to what the team has left of it", () => {
    const hardy = deal("hardy", "LAL", 6_000_000, 2);
    const use = (available: number) => ({ CHI: { exception: "room_mle" as const, playerIds: ["hardy"], available } });
    expect(validateTrade(setup(hardy), send("hardy", use(6_000_000)), C).legal).toBe(true);
    const short = validateTrade(setup(hardy), send("hardy", use(5_400_000)), C);
    // One violation, the exception's: the salary is not also reported as unmatched.
    expect(failed(short)).toEqual(["exception_absorption"]);
    expect(short.violations[0]!.reason).toMatch(/hardy counts \$6\.00M against it .* CHI has \$5\.40M of it left/);
  });

  it("counts unlikely bonuses and a trade bonus against it: post-assignment Salaries and Unlikely Bonuses", () => {
    const k = deal("bonus", "LAL", 5_000_000, 1, { tradeKickerPct: 0.1 });
    k.years[0]!.excludedPerformanceBonus = 400_000;
    expect(assignmentCharge(k, C)).toBe(5_500_000 + 400_000);
    const v = validateTrade(setup(k), send("bonus", { CHI: { exception: "room_mle", playerIds: ["bonus"], available: 5_700_000 } }), C);
    // On Dec 17, 116 of his 174 days are still to be earned, and the bonus is
    // 10% of that: $333,333, not $500,000.
    expect(failed(v)).toEqual(["exception_absorption"]);
    expect(assignmentCharge(k, C, "2026-12-17")).toBe(5_000_000 + 333_333 + 400_000);
  });

  it("holds each exception to its remaining term: two seasons, four, three", () => {
    expect(ASSIGNMENT_EXCEPTIONS.bae.maxRemainingSeasons).toBe(2);
    expect(ASSIGNMENT_EXCEPTIONS.ntmle.maxRemainingSeasons).toBe(4);
    expect(ASSIGNMENT_EXCEPTIONS.room_mle.maxRemainingSeasons).toBe(3);
    const four = deal("four", "LAL", 3_000_000, 4);
    expect(remainingSeasons(four, "2026-27")).toBe(4);
    expect(remainingSeasons(four, "2028-29")).toBe(2);
    const room = validateTrade(setup(four), send("four", { CHI: { exception: "room_mle", playerIds: ["four"], available: C.roomMLE } }), C);
    expect(failed(room)).toEqual(["exception_absorption"]);
    expect(room.violations[0]!.reason).toMatch(/four has 4 seasons left .* no more than 3/);
    const mid = validateTrade(setup(four), send("four", { CHI: { exception: "ntmle", playerIds: ["four"], available: C.nonTaxpayerMLE } }), C);
    expect(mid.legal).toBe(true);
  });

  it("the non-taxpayer mid-level and the bi-annual hard-cap the team at the first apron: rows B and A", () => {
    const k = deal("mid", "LAL", 5_000_000, 2);
    for (const [exception, row] of [["ntmle", "B"], ["bae", "A"]] as const) {
      const v = validateTrade(setup(k), send("mid", { CHI: { exception, playerIds: ["mid"], available: 5_477_000 } }), C);
      expect(v.legal, exception).toBe(true);
      expect(v.hardCaps).toEqual([expect.objectContaining({ teamId: "CHI", row, level: "first_apron", leagueYears: ["2026-27"] })]);
    }
    // $1 under the first apron before, over it after.
    const over = validateTrade(
      setup(k, C.firstApron - 1),
      send("mid", { CHI: { exception: "ntmle", playerIds: ["mid"], available: C.nonTaxpayerMLE } }),
      C,
    );
    expect(failed(over)).toEqual(["exception_first_apron"]);
    // The room mid-level carries no such line (§6(g) is subject to §6(n) only).
    const room = validateTrade(
      setup(k, C.firstApron - 1),
      send("mid", { CHI: { exception: "room_mle", playerIds: ["mid"], available: C.roomMLE } }),
      C,
    );
    expect(room.legal).toBe(true);
  });

  it("takes whole contracts, and leaves the rest of the leg to matching", () => {
    const data = league(
      [
        deal("CHI_FILLER", "CHI", 160_000_000),
        deal("out", "CHI", 10_000_000),
        deal("LAL_FILLER", "LAL", 170_000_000),
        deal("big", "LAL", 12_000_000),
        deal("small", "LAL", 6_000_000, 2),
      ],
      "2026-27",
    );
    const trade = (use?: Trade["exceptionUse"]): Trade => ({
      teams: ["LAL", "CHI"],
      players: [
        { playerId: "big", from: "LAL", to: "CHI" },
        { playerId: "small", from: "LAL", to: "CHI" },
        { playerId: "out", from: "CHI", to: "LAL" },
      ],
      date: "2026-12-17",
      ...(use ? { exceptionUse: use } : {}),
    });
    const v = validateTrade(data, trade({ CHI: { exception: "room_mle", playerIds: ["small"], available: C.roomMLE } }), C);
    const chi = v.teams.find((t) => t.teamId === "CHI")!;
    expect(chi.exceptionAbsorbed).toBe(6_000_000);
    expect(matchableIncoming(chi)).toBe(12_000_000);
    expect(v.checks.find((k) => k.ruleId === "salary_matching" && k.teamId === "CHI")!.ok).toBe(true);
    // A player who is not coming cannot be named.
    const wrong = validateTrade(data, trade({ CHI: { exception: "room_mle", playerIds: ["out"], available: C.roomMLE } }), C);
    expect(failed(wrong)).toContain("exception_absorption");
  });

  it("is gone once the Regular Season ends", () => {
    const after = validateTrade(
      setup(bronny),
      send("james", { CHI: { exception: "room_mle", playerIds: ["james"], available: C.roomMLE } }, "2027-06-20"),
      C,
    );
    expect(failed(after)).toContain("exception_absorption");
    expect(after.violations.find((x) => x.ruleId === "exception_absorption")!.reason).toMatch(/expired with the Regular Season/);
  });
});
