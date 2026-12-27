import { describe, it, expect } from "vitest";
import { stretchOn, stretchProvision, CALENDAR_2026_27, SEASON_2026_27 } from "../src/index";
import { SEASON_2025_26 as C } from "../src/constants/2025-26";

describe("stretch provision (2N+1 spread, 15%-of-cap guardrail)", () => {
  it("spreads remaining salary over twice the seasons plus one", () => {
    const r = stretchProvision(30_000_000, 2, C); // 2*2+1 = 5 years
    expect(r.years).toBe(5);
    expect(r.perYear).toBe(6_000_000);
    expect(r.legal).toBe(true);
  });
  it("flags a stretch whose per-year hit would exceed 15% of the cap", () => {
    // $100M over 1 remaining season -> 3 years -> $33.3M/yr > 15% of cap ($23.2M).
    const r = stretchProvision(100_000_000, 1, C);
    expect(r.years).toBe(3);
    expect(r.legal).toBe(false);
  });
});

// Art. VII §7(d)(6)(i): through Aug. 31 a stretch takes in this season; from
// Sept. 1 this season's salary is unchanged and only the later ones spread.
describe("a stretch depends on the day it is elected", () => {
  const owed = [
    { leagueYear: "2026-27", salary: 12_000_000 },
    { leagueYear: "2027-28", salary: 12_000_000 },
    { leagueYear: "2028-29", salary: 12_000_000 },
  ];
  const on = (date: string, other?: Record<string, number>) => stretchOn(date, owed, 3, CALENDAR_2026_27, SEASON_2026_27, other);
  it("August 31: all three seasons over seven, from this one", () => {
    expect(on("2026-08-31")).toMatchObject({ from: "2026-27", seasons: 3, years: 7, amount: 36_000_000, legal: true });
  });
  it("September 1 and in season: the two after it over five, from next season", () => {
    expect(on("2026-09-01")).toEqual(on("2026-12-26"));
    expect(on("2026-12-26")).toMatchObject({ from: "2027-28", seasons: 2, years: 5, amount: 24_000_000, perYear: 4_800_000, legal: true });
  });
  it("a contract in its last season has nothing left to spread", () => {
    expect(stretchOn("2026-12-26", owed.slice(0, 1), 1, CALENDAR_2026_27, SEASON_2026_27)).toBeNull();
    expect(stretchOn("2026-08-31", owed.slice(0, 1), 1, CALENDAR_2026_27, SEASON_2026_27)).toMatchObject({ years: 3, perYear: 4_000_000 });
  });
  it("is out if the team's waived players would pass 15% of the cap in any future season, this one aside", () => {
    const limit = SEASON_2026_27.salaryCap * 0.15;
    expect(on("2026-12-26", { "2028-29": limit - 4_800_000 })!.legal).toBe(true);
    expect(on("2026-12-26", { "2028-29": limit - 4_799_000 })!.legal).toBe(false);
    expect(on("2026-12-26", { "2026-27": limit * 2 })!.legal).toBe(true);
  });
});
