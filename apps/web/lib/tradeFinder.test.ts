import { describe, it, expect } from "vitest";
import { findTradePackages } from "@/lib/tradeFinder";
import type { Contract, LeagueData } from "@apron/cba-engine";
import { BASE_CONTRACTS, SIM_DATE, applyMove, hardCapDetailFor, judgeWithExceptions, leagueData, normName, sessionHardCaps, type Move } from "@/lib/league";

const c = (playerId: string, teamId: string, salary: number): Contract => ({
  playerId,
  playerName: playerId,
  teamId,
  years: [{ leagueYear: "2026-27", salary, guarantee: "full" }],
});

const data: LeagueData = {
  leagueYear: "2026-27",
  teams: [
    { id: "AAA", name: "AAA" },
    { id: "BBB", name: "BBB" },
  ],
  contracts: [
    c("target", "BBB", 30_000_000),
    c("a1", "AAA", 28_000_000),
    c("a2", "AAA", 6_000_000),
    c("a3", "AAA", 2_500_000),
  ],
};

describe("findTradePackages", () => {
  it("returns legal packages ranked by two-way salary fit", () => {
    const pkgs = findTradePackages(data, "AAA", "target");
    expect(pkgs.length).toBeGreaterThan(0);
    // The tightest two-way salary match comes first.
    const fits = pkgs.map((p) => Math.abs(p.outSalary - p.inSalary));
    expect(fits).toEqual([...fits].sort((x, y) => x - y));
    for (const p of pkgs) {
      expect(Array.isArray(p.sweeteners)).toBe(true);
      // A package either sends salary in a sane band of what comes back, or
      // sends nothing at all (pure cap-room absorption — AAA is far under cap).
      if (p.players.length > 0) expect(p.outSalary).toBeGreaterThan(p.inSalary * 0.35);
    }
    // This far under the cap, absorbing the target with no outgoing salary
    // must be among the options (the old finder could never propose it).
    expect(pkgs.some((p) => p.players.length === 0)).toBe(true);
  });
  it("never proposes a package to the seller's own team", () => {
    expect(findTradePackages(data, "BBB", "target")).toEqual([]);
  });
});

// The question that found it, Dec 30, 2026: with the agreed Anthony Davis trade
// made on the board, the finder said Golden State had no legal trade for Andrew
// Wiggins, and the board ruled one legal.
describe("a trade that needs more of the seller's players", () => {
  const p = (name: string) => BASE_CONTRACTS.find((x) => !x.deadMoney && normName(x.playerName) === normName(name))!;
  const davis = p("Anthony Davis");
  const moves: Move[] =
    davis.teamId === "GSW"
      ? []
      : [{ kind: "trade", label: "t", players: [...["Draymond Green", "Kristaps Porziņģis", "Moses Moody"].map((n) => ({ playerId: p(n).playerId, to: davis.teamId })), { playerId: davis.playerId, to: "GSW" }] }];
  const contracts = moves.reduce(applyMove, BASE_CONTRACTS);
  const data = leagueData(contracts, moves);
  const caps = sessionHardCaps(moves);
  const rules = { moves, hardCapOf: (t: string) => Math.min(caps[t] ?? Infinity, hardCapDetailFor(t, Infinity)?.line ?? Infinity) };
  const wiggins = p("Andrew Wiggins");

  it("finds Golden State a way to Wiggins, and every one stands up on the board", () => {
    if (wiggins.teamId !== "MIA" || p("Jimmy Butler").teamId !== "GSW") return; // a real trade since
    const found = findTradePackages(data, "GSW", wiggins.playerId, 3, 10, {}, SIM_DATE, rules);
    expect(found.length).toBeGreaterThan(0);
    for (const f of found) {
      const v = judgeWithExceptions(
        data,
        {
          teams: ["GSW", "MIA"],
          players: [
            ...f.players.map((x) => ({ playerId: x.playerId, from: "GSW", to: "MIA" })),
            ...[wiggins, ...f.sweeteners].map((x) => ({ playerId: x.playerId, from: "MIA", to: "GSW" })),
          ],
          date: SIM_DATE,
        },
        moves,
      ).verdict;
      expect(v.legal).toBe(true);
      for (const t of v.teams) expect(t.postTradeSalary).toBeLessThanOrEqual(rules.hardCapOf(t.teamId) + 1);
    }
  });
});
