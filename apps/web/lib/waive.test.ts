import { describe, it, expect } from "vitest";
import {
  BASE_CONTRACTS,
  applyMove,
  computeWaive,
  rosterOf,
  deadMoneyOf,
  currentSalary,
  leagueData,
  C,
  YEAR,
  type Move,
} from "@/lib/league";
import { teamSalary } from "@apron/cba-engine";
import type { Contract } from "@apron/cba-engine";

function contract(years: Contract["years"], over: Partial<Contract> = {}): Contract {
  return { playerId: "test01", playerName: "Test Player", teamId: "BOS", years, ...over };
}

import { regularSeasonDays, seasonDaysLeft, seasonGuaranteedFrom } from "@apron/cba-engine";
import { CALENDAR, IN_SEASON, SIM_DATE } from "@/lib/league";

/** The share of a season's non-guaranteed salary a player keeps if waived on
 * the sim's day: nothing out of season, all of it from Jan. 8, and otherwise
 * the days he has been paid for plus two on waivers (see computeWaive). */
const earnedShare = () => {
  if (!IN_SEASON) return 0;
  if (SIM_DATE >= seasonGuaranteedFrom(CALENDAR)) return 1;
  const days = regularSeasonDays(CALENDAR);
  return Math.min(days, days - seasonDaysLeft(SIM_DATE, CALENDAR) + 1 + 2) / days;
};

/** From Sept. 1 a stretch leaves this season's salary alone (§7(d)(6)(i)(A)). */
const LATER_ONLY = SIM_DATE > CALENDAR.stretchDeadline;

describe("computeWaive — dead money + stretch (Art. VII §7)", () => {
  it("spreads a fully-guaranteed 2-year deal: all of it in the summer, the second season alone after Aug. 31", () => {
    const w = computeWaive(
      contract([
        { leagueYear: "2026-27", salary: 20_000_000, guarantee: "full" },
        { leagueYear: "2027-28", salary: 20_000_000, guarantee: "full" },
      ]),
    );
    expect(w.guaranteedTotal).toBe(40_000_000);
    expect(w.remainingSeasons).toBe(2);
    const perYear = LATER_ONLY ? 20_000_000 / 3 : 8_000_000;
    expect(w.stretch).toMatchObject({ from: LATER_ONLY ? "2027-28" : "2026-27", years: LATER_ONLY ? 3 : 5, legal: true });
    expect(w.stretch!.perYear).toBeCloseTo(perYear, 0);
    expect(w.stretchedYears.find((y) => y.leagueYear === YEAR)!.salary).toBe(LATER_ONLY ? 20_000_000 : 8_000_000);
  });

  it("a team option is not owed and not counted; a player option is both", () => {
    const deal = (guarantee: Contract["years"][number]["guarantee"], guaranteed?: number) =>
      computeWaive(
        contract([
          { leagueYear: "2026-27", salary: 20_000_000, guarantee: "full" },
          { leagueYear: "2027-28", salary: 22_000_000, guarantee, guaranteed },
        ]),
      );
    expect(deal("team_option")).toMatchObject({ guaranteedTotal: 20_000_000, remainingSeasons: 1 });
    expect(deal("player_option")).toMatchObject({ guaranteedTotal: 42_000_000, remainingSeasons: 2 });
    expect(deal("mutual_option")).toMatchObject({ guaranteedTotal: 42_000_000, remainingSeasons: 2 });
    expect(deal("player_option", 3_000_000).guaranteedTotal).toBe(23_000_000);
  });

  it("on the sheet: Josh Hart's option goes with him, and Damian Lillard's is owed", () => {
    const by = (name: string) => computeWaive(BASE_CONTRACTS.find((c) => c.playerName === name && !c.deadMoney)!);
    expect(by("Josh Hart").straightYears.map((y) => y.leagueYear)).toEqual(["2026-27"]);
    expect(by("Damian Lillard").straightYears.map((y) => y.leagueYear)).toEqual(["2026-27", "2027-28"]);
    expect(by("Buddy Hield").straightYears.at(-1)).toMatchObject({ leagueYear: "2027-28", salary: 3_136_364 });
  });

  it("the 15% limit counts everyone the team has waived, not him alone", () => {
    const him = contract([
      { leagueYear: "2026-27", salary: 10_000_000, guarantee: "full" },
      { leagueYear: "2027-28", salary: 10_000_000, guarantee: "full" },
    ]);
    const dead = (salary: number, leagueYear = "2028-29") =>
      contract([{ leagueYear, salary, guarantee: "full" }], { playerId: "gone01", deadMoney: true });
    expect(computeWaive(him, [him, dead(5_000_000)]).stretch!.legal).toBe(true);
    expect(computeWaive(him, [him, dead(23_000_000)]).stretch!.legal).toBe(false);
    // Another team's dead money is not in the count.
    expect(computeWaive(him, [him, { ...dead(23_000_000), teamId: "NYK" }]).stretch!.legal).toBe(true);
  });

  it("counts only guaranteed money — non-guaranteed years wash out", () => {
    const w = computeWaive(
      contract([
        { leagueYear: "2026-27", salary: 5_000_000, guarantee: "full" },
        { leagueYear: "2027-28", salary: 6_000_000, guarantee: "non_guaranteed" },
      ]),
    );
    expect(w.guaranteedTotal).toBe(5_000_000);
    expect(w.straightYears).toHaveLength(1);
    // The seasons counted are the deal's, not just the guaranteed rows, but
    // only the $5M spreads; after Aug. 31 none of it does.
    if (LATER_ONLY) expect(w.stretch).toBeNull();
    else expect(w.stretch).toMatchObject({ years: 5, perYear: 1_000_000 });
  });

  it("a non-guaranteed contract owes only the days he has been paid for, and nothing out of season", () => {
    const w = computeWaive(contract([{ leagueYear: "2026-27", salary: 2_000_000, guarantee: "non_guaranteed" }]));
    const owed = Math.round(2_000_000 * earnedShare());
    expect(w.guaranteedTotal).toBe(owed);
    expect(w.straightYears).toHaveLength(owed ? 1 : 0);
    // Next season's non-guaranteed money is never owed.
    const two = computeWaive(contract([
      { leagueYear: "2026-27", salary: 2_000_000, guarantee: "non_guaranteed" },
      { leagueYear: "2027-28", salary: 2_100_000, guarantee: "non_guaranteed" },
    ]));
    expect(two.guaranteedTotal).toBe(owed);
  });

  it("a contract signed in season is paid by its own days: three if he is cut the day he signs", () => {
    if (!IN_SEASON || SIM_DATE >= seasonGuaranteedFrom(CALENDAR)) return;
    const left = seasonDaysLeft(SIM_DATE, CALENDAR);
    const salary = 1_000_000;
    const w = computeWaive({ ...contract([{ leagueYear: "2026-27", salary, guarantee: "non_guaranteed" }]), paidDays: left });
    expect(w.open?.days).toBe(Math.min(left, 3));
    expect(w.guaranteedTotal).toBe(Math.round((salary / left) * Math.min(left, 3)));
  });

  it("flags an illegal stretch when the per-year hit exceeds 15% of the cap", () => {
    // A huge guarantee over 3 or 5 seasons still clears 15% in each.
    const big = C.salaryCap;
    const w = computeWaive(
      contract([
        { leagueYear: "2026-27", salary: big, guarantee: "full" },
        { leagueYear: "2027-28", salary: big, guarantee: "full" },
      ]),
    );
    expect(w.stretch!.legal).toBe(false);
  });
});

describe("waive move through applyMove", () => {
  // A fully-guaranteed Celtic with a real 2026-27 salary makes a stable anchor.
  const anchor = () =>
    BASE_CONTRACTS.find(
      (c) =>
        c.teamId === "BOS" &&
        !c.deadMoney &&
        currentSalary(c) > 0 &&
        c.years.some((y) => y.leagueYear === YEAR && y.guarantee === "full"),
    )!;
  const waive = (playerId: string, stretch = false): Move => ({ kind: "waive", label: "Waive", playerId, stretch });

  it("straight waive: player off the roster, dead money on the books, this-year cap unchanged", () => {
    const p = anchor();
    const before = teamSalary(leagueData(BASE_CONTRACTS), "BOS", YEAR);
    const out = applyMove(BASE_CONTRACTS, waive(p.playerId));
    const row = out.find((c) => c.playerId === p.playerId)!;

    expect(row.deadMoney).toBe(true);
    expect(rosterOf(out, "BOS").some((c) => c.playerId === p.playerId)).toBe(false);
    expect(deadMoneyOf(out, "BOS").some((c) => c.playerId === p.playerId)).toBe(true);
    // You still owe the guaranteed money this season — the charge just moves
    // from the roster to dead money, so 2026-27 team salary doesn't change.
    expect(teamSalary(leagueData(out), "BOS", YEAR)).toBeCloseTo(before, -3);
  });

  it("stretched waive: the dead money is the same, spread as §7(d)(6) says", () => {
    const p = BASE_CONTRACTS.find(
      (c) => c.teamId === "BOS" && !c.deadMoney && c.years.filter((y) => y.leagueYear >= YEAR && y.guarantee === "full").length >= 2,
    )!;
    const w = computeWaive(p);
    const before = teamSalary(leagueData(BASE_CONTRACTS), "BOS", YEAR);
    const out = applyMove(BASE_CONTRACTS, waive(p.playerId, true));
    const row = out.find((c) => c.playerId === p.playerId)!;

    expect(row.deadMoney).toBe(true);
    expect(row.years).toHaveLength(w.stretch!.years + (LATER_ONLY ? 1 : 0));
    // Total dead money is preserved (within per-year rounding).
    const total = row.years.reduce((s, y) => s + y.salary, 0);
    expect(Math.abs(total - w.guaranteedTotal)).toBeLessThan(w.stretch!.years + 1);
    // Next season's hit is lower. This season's is too, in the summer only.
    expect(row.years.find((y) => y.leagueYear === "2027-28")!.salary).toBeLessThan(w.straightYears.find((y) => y.leagueYear === "2027-28")!.salary);
    const after = teamSalary(leagueData(out), "BOS", YEAR);
    if (LATER_ONLY) expect(after).toBeCloseTo(before, -3);
    else expect(after).toBeLessThan(before);
  });
});
