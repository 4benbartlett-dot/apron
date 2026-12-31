import { describe, it, expect } from "vitest";
import { tradeBonusOn, arrivalSalary, SEASON_2026_27 as C, type Contract, type ContractYear } from "../src/index";

// Art. XXIV §2(a): a share of the Base Compensation still to be earned on the
// day of the trade, option years left out. Art. VII §3(b)(2): spread over the
// seasons by how much of each is guaranteed. Until Dec 30, 2026 the engine
// added the share of the whole season's salary on every day of the season.
const deal = (salaries: (number | [number, ContractYear["guarantee"], number?])[], extra: Partial<Contract> = {}): Contract => ({
  playerId: "p",
  playerName: "P",
  teamId: "DEN",
  yearsOfService: 12,
  years: salaries.map((s, i) => {
    const [salary, guarantee, guaranteed] = Array.isArray(s) ? s : [s, "full" as const, undefined];
    return { leagueYear: `${2026 + i}-${27 + i}`, salary, guarantee, ...(guaranteed != null ? { guaranteed } : {}) };
  }),
  ...extra,
});

describe("a trade bonus on the day of the trade", () => {
  it("Aaron Gordon's, Dec 16, 2026: 3% of 117 days and one more season, over two: the $840,581 that was filed", () => {
    const gordon = deal([31_978_037, 34_536_280, [37_094_523, "player_option"]], { tradeKickerPct: 0.03 });
    const b = tradeBonusOn(gordon, C, "2026-12-16")!;
    expect(b.thisSeason).toBe(840_581);
    expect(b.seasons).toEqual({ "2026-27": 840_581, "2027-28": 840_581 });
    expect(b.capped).toBe(false);
    expect(arrivalSalary(gordon, C, "2026-12-16")).toBe(32_818_618);
  });

  it("shrinks by a day's pay each day, and is whole before opening night", () => {
    const one = deal([17_400_000], { tradeKickerPct: 0.1 }); // $100,000 a day
    const on = (d?: string) => tradeBonusOn(one, C, d)!.total;
    expect(on()).toBe(1_740_000);
    expect(on("2026-09-01")).toBe(1_740_000);
    expect(on("2026-12-16") - on("2026-12-17")).toBe(10_000);
    expect(on("2027-05-01")).toBe(0);
  });

  it("lands on the guaranteed seasons, all of it on this one if none is", () => {
    const half = deal([10_000_000, [10_000_000, "partial", 5_000_000]], { tradeKickerPct: 0.15 });
    expect(tradeBonusOn(half, C)!.seasons).toEqual({ "2026-27": 2_000_000, "2027-28": 1_000_000 });
    const none = deal([[10_000_000, "non_guaranteed"], [10_000_000, "non_guaranteed"]], { tradeKickerPct: 0.15 });
    expect(tradeBonusOn(none, C)!.seasons).toEqual({ "2026-27": 3_000_000, "2027-28": 0 });
  });

  it("stops at his own maximum: his years of service, or what his contract started at", () => {
    // Seven years in: 30% of the cap. It used to be 35% for everybody.
    const seven = deal([49_000_000], { tradeKickerPct: 0.15, yearsOfService: 8 });
    expect(tradeBonusOn(seven, C)).toMatchObject({ thisSeason: C.maxSalary["7-9"] - 49_000_000, capped: true });
    const edwards = deal([48_924_624], { tradeKickerPct: 0.15, yearsOfService: 6 });
    expect(tradeBonusOn(edwards, C)!.total).toBe(0);
    expect(tradeBonusOn({ ...edwards, maxSalaryPct: 0.3 }, C)!.total).toBe(Math.round(0.3 * C.salaryCap) - 48_924_624);
  });

  it("stops at a dollar limit the contract sets", () => {
    expect(tradeBonusOn(deal([20_000_000], { tradeKickerPct: 0.15, tradeKickerMax: 1_000_000 }), C)!.total).toBe(1_000_000);
  });

  it("is nothing without one, and nothing on dead money", () => {
    expect(tradeBonusOn(deal([20_000_000]), C)).toBeNull();
    expect(tradeBonusOn(deal([20_000_000], { tradeKickerPct: 0.15, deadMoney: true }), C)).toBeNull();
  });
});
