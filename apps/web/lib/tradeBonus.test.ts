import { describe, it, expect } from "vitest";
import { arrivalSalary, teamSalary, tradeBonusOn, validateTrade } from "@apron/cba-engine";
import { TRADE_BONUSES, TRADE_BONUSES_SETTLED } from "@apron/data";
import {
  ADOPTED_FILINGS,
  BASE_CONTRACTS,
  C,
  SIM_DATE,
  YEAR,
  applyMove,
  computeWaive,
  currentSalary,
  leagueData,
  normName,
  type Move,
} from "@/lib/league";
import { freeAgentsWaivedOnBoard, signingBars } from "@/lib/released";
import { rewind } from "@/lib/replayRewind";
import { sanitizeMoves } from "@/lib/moveGuard";

const live = (name: string) => BASE_CONTRACTS.find((c) => !c.deadMoney && normName(c.playerName) === normName(name))!;
const season = (c: { years: { leagueYear: string; salary: number }[] }, y = YEAR) => c.years.find((x) => x.leagueYear === y)?.salary ?? 0;

// Until Dec 30, 2026 five contracts carried a trade bonus and Hoops Rumors
// listed forty-odd, Draymond Green's 15% among them.
describe("who has a trade bonus", () => {
  it("is Hoops Rumors' list for 2026-27, each player on a roster", () => {
    expect(TRADE_BONUSES).toHaveLength(41);
    for (const b of TRADE_BONUSES) {
      const c = live(b.player);
      expect(c, b.player).toBeDefined();
      expect(c.tradeKickerPct, b.player).toBe(b.pct);
    }
  });

  it("and nobody carries one from anywhere else", () => {
    const listed = new Set(TRADE_BONUSES.map((b) => normName(b.player)));
    for (const c of BASE_CONTRACTS) if (c.tradeKickerPct) expect(listed.has(normName(c.playerName)), c.playerName).toBe(true);
    for (const s of TRADE_BONUSES_SETTLED) expect(live(s.player).tradeKickerPct, s.player).toBeUndefined();
  });

  it("pays nothing to the six Hoops Rumors says are already at the maximum", () => {
    const zero = TRADE_BONUSES.filter((b) => b.listed === "at_max").map((b) => b.player);
    expect(zero).toHaveLength(6);
    for (const p of zero) expect(tradeBonusOn(live(p), C, SIM_DATE)!.total, p).toBe(0);
    // And something to everyone it says still has one.
    for (const b of TRADE_BONUSES.filter((x) => !x.listed)) expect(tradeBonusOn(live(b.player), C)!.thisSeason, b.player).toBeGreaterThan(0);
  });
});

describe("the bonuses this season's trades paid", () => {
  it("come out of the rule: Gordon's to the dollar, Jones Jr.'s a day's pay from Spotrac's", () => {
    const before = rewind(BASE_CONTRACTS, "2026-12-15", ["DEN", "LAC"]);
    const paid = (name: string, pct: number) => {
      const { tradeBonusPaid: known, ...c } = before.find((x) => !x.deadMoney && normName(x.playerName) === normName(name))!;
      return { known: known!, rule: tradeBonusOn({ ...c, tradeKickerPct: pct }, C, "2026-12-16")!.thisSeason };
    };
    const gordon = paid("Aaron Gordon", 0.03);
    expect(gordon.rule).toBe(gordon.known);
    // One trade, two day counts: Spotrac's figure for Jones is 116 of 174 days
    // and for Gordon 117. The rule uses 117 for both.
    const jones = paid("Derrick Jones Jr.", 0.05);
    expect(jones.known).toBe(Math.round((10_476_190 * 0.05 * 116) / 174));
    expect(Math.abs(jones.rule - jones.known - (10_476_190 * 0.05) / 174)).toBeLessThan(1);
    expect(ADOPTED_FILINGS.filter((a) => a.tradeBonus).length).toBeGreaterThanOrEqual(4);
  });
});

describe("a trade on the board pays it", () => {
  const green = live("Draymond Green");
  const davis = live("Anthony Davis");
  const trade: Move = {
    kind: "trade",
    label: "t",
    players: [green, live("Kristaps Porziņģis"), live("Moses Moody")].map((c) => ({ playerId: c.playerId, to: "WAS" })).concat({ playerId: davis.playerId, to: "GSW" }),
  };
  const after = [trade].reduce(applyMove, BASE_CONTRACTS);
  const him = after.find((c) => c.playerId === green.playerId && !c.deadMoney)!;
  const bonus = tradeBonusOn(green, C, SIM_DATE)!.thisSeason;

  it("onto the salary the new team carries, once", () => {
    if (green.teamId !== "GSW") return; // the trade went through
    expect(bonus).toBeGreaterThan(0);
    expect(season(him)).toBe(currentSalary(green) + bonus);
    expect(him.tradeKickerPct).toBeUndefined();
    expect(arrivalSalary(him, C, SIM_DATE)).toBe(season(him));
    // What the verdict said Washington would carry is what it carries.
    const v = validateTrade(leagueData(BASE_CONTRACTS), { teams: ["GSW", "WAS"], players: trade.players.map((p) => ({ ...p, from: p.to === "WAS" ? "GSW" : "WAS" })), date: SIM_DATE }, C);
    const was = v.teams.find((t) => t.teamId === "WAS")!;
    expect(teamSalary(leagueData(after), "WAS") - teamSalary(leagueData(BASE_CONTRACTS), "WAS")).toBe(Math.round(was.incomingSalary - was.outgoingCapSalary));
  });
});

// "is waive the same thing as buy out?" It isn't: in a buyout he gives some
// of it back (Art. II §3(p)), and the team can't have him back.
describe("a buyout", () => {
  const green = live("Draymond Green");
  const full = computeWaive(green);

  it("can only give back what he hasn't earned, and comes off dead money dollar for dollar", () => {
    expect(full.unearned).toBeGreaterThan(0);
    expect(full.unearned).toBeLessThan(full.guaranteedTotal);
    expect(computeWaive(green, [], 2_000_000).guaranteedTotal).toBe(full.guaranteedTotal - 2_000_000);
    expect(computeWaive(green, [], 1e9).guaranteedTotal).toBe(full.guaranteedTotal - full.unearned);
    expect(computeWaive(green, [], 0)).toEqual(full);
  });

  it("leaves a trade bonus out of what he can give back: it has been paid", () => {
    const c = live("Draymond Green");
    const traded = applyMove(BASE_CONTRACTS, { kind: "trade", label: "t", players: [{ playerId: c.playerId, to: c.teamId === "WAS" ? "GSW" : "WAS" }] }).find((x) => x.playerId === c.playerId)!;
    expect(computeWaive(traded).unearned).toBe(computeWaive(c).unearned);
  });

  it("over more than one season, comes off each by what is left of it (Art. VII §7(d)(5)(i))", () => {
    const two = live("Clint Capela"); // $7.0M, then $7.4M, both guaranteed
    const w = computeWaive(two);
    const cut = computeWaive(two, [], 3_000_000);
    const off = w.straightYears.map((y, i) => y.salary - cut.straightYears[i]!.salary);
    expect(off.reduce((s, n) => s + n, 0)).toBe(3_000_000);
    expect(off[1]! / off[0]!).toBeCloseTo(w.straightYears[1]!.salary / (w.unearned - w.straightYears[1]!.salary), 3);
  });

  it("books the lower charge, and bars the team for a year where a waive doesn't", () => {
    const buyout: Move = { kind: "waive", label: "b", playerId: green.playerId, buyout: 2_000_000 };
    const dead = applyMove(BASE_CONTRACTS, buyout).find((c) => c.playerId === green.playerId && c.deadMoney)!;
    expect(season(dead)).toBe(full.guaranteedTotal - 2_000_000);
    const bars = (m: Move) => signingBars(freeAgentsWaivedOnBoard([m])[0]!, green.teamId, 0, [m]).filter((b) => b.rule === "no-return");
    expect(bars(buyout)[0]).toMatchObject({ cite: "Art. VII §7(d)(5)(ii)" });
    expect(bars({ kind: "waive", label: "w", playerId: green.playerId })).toEqual([]);
  });

  it("is saved with the session, and a bad amount is dropped", () => {
    const ok = { kind: "waive", label: "b", playerId: green.playerId, buyout: 2_000_000 };
    expect(sanitizeMoves([ok])).toEqual([ok]);
    expect(sanitizeMoves([{ ...ok, buyout: -5 }, { ...ok, buyout: "all" }])).toEqual([]);
  });
});
