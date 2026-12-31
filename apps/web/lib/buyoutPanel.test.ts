/**
 * "what is normal? what level of give back?" (Dec 30, 2026). The buyout sheet
 * opened on a bare dollar box. It opens on the usual amount now, and what
 * follows it is a list of who can sign him.
 */
import { describe, expect, it } from "vitest";
import { apronTeamSalary, regularSeasonDays, seasonDaysLeft, teamSalary } from "@apron/cba-engine";
import {
  BASE_CONTRACTS, C, CALENDAR, IN_SEASON, SIM_DATE, TEAM_IDS, YEAR,
  applyMove, boardFirstYear, computeWaive, currentSalary, feedStateOf, isoPlusDays, leagueData, rosterOf, signableFrom,
  type Move,
} from "@/lib/league";
import { freeAgentsWaivedOnBoard, signingBars } from "@/lib/released";
import { signingMarket, type SheetView } from "@/lib/buyout";
import { sanitizeMoves } from "@/lib/moveGuard";

const green = BASE_CONTRACTS.find((c) => c.playerName === "Draymond Green" && !c.deadMoney)!;
const to = (team: string): Move => ({ kind: "trade", label: "t", players: [{ playerId: green.playerId, to: team }] });
const buyout: Move = { kind: "waive", label: "b", playerId: green.playerId, buyout: 2_000_000 };
const sheetOf = (moves: Move[]): SheetView => {
  const cs = moves.reduce(applyMove, BASE_CONTRACTS);
  const data = leagueData(cs, moves);
  return {
    moves,
    salaryOf: (t) => teamSalary(data, t, YEAR),
    apronOf: (t) => apronTeamSalary(data, t, C),
    holdsOf: () => 0,
    hardCapOf: (t) => feedStateOf(t).hardCap,
    rosterSize: (t) => rosterOf(cs, t).length,
  };
};

describe("what a player usually gives back", () => {
  it("is the minimum by the day, as Kyle Lowry's and Caldwell-Pope's were", () => {
    // Lowry, Feb 2024: 62 of 174 days of the 2023-24 ten-year minimum.
    expect(Math.round((3_196_448 * 62) / 174)).toBe(1_138_964);
    // Caldwell-Pope, Jul 2026: all of the 2026-27 one.
    expect(C.minimumSalaries[10]).toBe(3_876_529);
    if (!IN_SEASON) return;
    const w = computeWaive(green);
    const days = seasonDaysLeft(isoPlusDays(SIM_DATE, 2), CALENDAR);
    expect(w.usualGiveBack).toBe(Math.min(w.unearned, Math.round((C.minimumSalaries[10]! * days) / regularSeasonDays(CALENDAR))));
  });

  it("is what a minimum pays him the day he clears waivers, so he comes out even", () => {
    if (!IN_SEASON) return;
    const fa = freeAgentsWaivedOnBoard([buyout])[0]!;
    const next = boardFirstYear(fa.playerId, C.minimumSalaries[10]!, 1, "minimum", signableFrom(fa));
    expect(computeWaive(green).usualGiveBack).toBe(next.paid);
    const sign: Move = { kind: "sign", label: "s", playerId: fa.playerId, playerName: fa.playerName, teamId: "BOS", salary: C.minimumSalaries[10]!, years: 1, mechanism: "minimum", on: signableFrom(fa) };
    const signed = [buyout, sign].reduce(applyMove, BASE_CONTRACTS).find((c) => c.playerId === fa.playerId && c.teamId === "BOS")!;
    expect(currentSalary(signed)).toBe(next.booked);
    expect(sanitizeMoves([sign])).toEqual([sign]);
    expect(sanitizeMoves([{ ...sign, on: "tomorrow" }])).toEqual([]);
  });

  it("never asks for more than he has left to earn", () => {
    for (const c of BASE_CONTRACTS.filter((x) => !x.deadMoney && !x.twoWay)) {
      const w = computeWaive(c);
      expect(w.usualGiveBack, c.playerName).toBeLessThanOrEqual(w.unearned);
    }
  });
});

describe("who can sign him after it", () => {
  const moves = green.teamId === "GSW" ? [to("WAS"), buyout] : [buyout];
  const fa = freeAgentsWaivedOnBoard(moves)[0]!;
  const market = signingMarket(fa, sheetOf(moves));

  it("answers for all thirty teams with the bars the signing sheet shows", () => {
    expect(market.map((t) => t.team).sort()).toEqual([...TEAM_IDS].sort());
    for (const t of market) if (!t.bars.length) expect(t.apron + t.offer, t.team).toBeLessThanOrEqual(C.firstApron + 1);
    for (const t of market) for (const b of t.bars) expect(b.short.length, b.short).toBeLessThan(80);
  });

  it("Houston can, with what is left of its full mid-level", () => {
    const hou = market.find((t) => t.team === "HOU")!;
    expect(hou.bars).toEqual([]);
    expect(hou.via).toBe("Non-Tax MLE");
    expect(hou.offer).toBeLessThanOrEqual(C.nonTaxpayerMLE - 6_064_000);
  });
});

// "couldn't he be rerouted to third team and then like Mike Conley, warriors
// could in theory sign him after buy out". Yes, for §8(h). Minnesota traded
// Conley to Chicago on Feb 3, 2026, Chicago traded him to Charlotte, Charlotte
// waived him, and he was a Timberwolf again on Feb 17.
describe("a player traded twice before he is let go", () => {
  const rules = (moves: Move[], team: string) => signingBars(freeAgentsWaivedOnBoard(moves)[0]!, team, 0, moves).map((b) => b.cite);
  it("the no-return rule falls on the last team that traded him, not the first", () => {
    if (green.teamId !== "GSW") return;
    const once = [to("WAS"), buyout];
    const twice = [to("WAS"), to("CHA"), buyout];
    expect(rules(once, "GSW")).toContain("Art. VII §8(h)");
    expect(rules(twice, "GSW")).not.toContain("Art. VII §8(h)");
    expect(rules(twice, "WAS")).toEqual(["Art. VII §8(h)"]);
    expect(rules(twice, "CHA")).toEqual(["Art. VII §7(d)(5)(ii)"]);
    // Golden State is still out: it used its taxpayer mid-level.
    expect(rules(twice, "GSW")).toEqual(["Art. VII §2(e)(2)(iii)(B)"]);
  });
});
