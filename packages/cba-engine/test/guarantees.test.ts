import { describe, expect, it } from "vitest";
import {
  SEASON_2026_27,
  daysEarned,
  maxIncomingSalary,
  outgoingTradeSalary,
  seasonGuaranteedFrom,
  securedSalary,
  validateTrade,
  type Contract,
  type LeagueCalendar,
  type LeagueData,
} from "../src";

const C = SEASON_2026_27;
const CAL = C.calendar as LeagueCalendar;
const plus = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const deal = (years: Contract["years"], over: Partial<Contract> = {}): Contract => ({
  playerId: "p", playerName: "Test Player", teamId: "AAA", yearsOfService: 8, years, ...over,
});

// The agreement's own illustration (Art. VII §6(j)(6)): $8 million in each of
// two seasons, $1 million of each protected.
const example = deal([
  { leagueYear: "2026-27", salary: 8_000_000, guarantee: "partial", guaranteed: 1_000_000 },
  { leagueYear: "2027-28", salary: 8_000_000, guarantee: "partial", guaranteed: 1_000_000 },
]);

describe("what a player counts for going out (Art. VII §6(j)(6))", () => {
  it("(W) the day before the season, what is protected", () => {
    expect(outgoingTradeSalary(example, C, plus(CAL.openingNight, -1))).toBe(1_000_000);
  });

  it("(X) a quarter of the way through, what he has earned", () => {
    // 174 days: 43 and a half is a quarter.
    const quarter = plus(CAL.openingNight, 43);
    expect(daysEarned(example, quarter, CAL)).toEqual({ days: 44, of: 174 });
    expect(outgoingTradeSalary(example, C, quarter)).toBe(Math.round((8_000_000 * 44) / 174));
    expect(Math.abs(outgoingTradeSalary(example, C, quarter) - 2_000_000)).toBeLessThan(8_000_000 / 174);
    // Until he has earned $1 million the protected part is more.
    expect(outgoingTradeSalary(example, C, plus(CAL.openingNight, 10))).toBe(1_000_000);
  });

  it("(Y) on January 8, all of it, and not the day before", () => {
    expect(seasonGuaranteedFrom(CAL)).toBe("2027-01-08");
    expect(outgoingTradeSalary(example, C, "2027-01-08")).toBe(8_000_000);
    expect(outgoingTradeSalary(example, C, "2027-01-07")).toBeLessThan(4_000_000);
    expect(outgoingTradeSalary(example, C, CAL.regularSeasonEnd)).toBe(8_000_000);
  });

  it("(Z) the day after the season, the lesser of this season's and what next season protects", () => {
    expect(outgoingTradeSalary(example, C, plus(CAL.regularSeasonEnd, 1))).toBe(1_000_000);
    // Fully guaranteed next season: his salary, whichever season's is less.
    const falling = deal([{ leagueYear: "2026-27", salary: 10_000_000, guarantee: "full" }, { leagueYear: "2027-28", salary: 9_000_000, guarantee: "full" }]);
    expect(outgoingTradeSalary(falling, C, plus(CAL.regularSeasonEnd, 1))).toBe(9_000_000);
    expect(outgoingTradeSalary(falling, C, CAL.regularSeasonEnd)).toBe(10_000_000);
  });

  it("a guaranteed contract, or a trade with no date, counts in full", () => {
    expect(outgoingTradeSalary(deal([{ leagueYear: "2026-27", salary: 8_000_000, guarantee: "full" }]), C, "2026-12-26")).toBe(8_000_000);
    expect(outgoingTradeSalary(example, C, undefined)).toBe(8_000_000);
  });

  it("a one-year veteran minimum is earned at what he is paid, and never counts for more than the league's figure", () => {
    // §6(j)(6)(ii) leaves the reimbursed part out of what is unearned.
    const vet = deal([{ leagueYear: "2026-27", salary: 2_449_421, guarantee: "non_guaranteed", pays: 3_876_529 }]);
    const day = plus(CAL.openingNight, 59);
    expect(outgoingTradeSalary(vet, C, day)).toBe(Math.round((3_876_529 * 60) / 174));
    expect(outgoingTradeSalary({ ...vet, years: [{ ...vet.years[0]!, pays: 9_000_000 }] }, C, day)).toBe(2_449_421);
  });
});

describe("what a season owes a player on a day", () => {
  it("a contract's own date comes before January 8 if it is sooner", () => {
    const y = { leagueYear: "2026-27", salary: 2_845_883, guarantee: "partial" as const, guaranteed: 500_000, fullOn: "2026-12-30" };
    expect(securedSalary(deal([y]), y, "2026-12-29", CAL)).toBeLessThan(2_845_883);
    expect(securedSalary(deal([y]), y, "2026-12-30", CAL)).toBe(2_845_883);
  });

  it("next season owes only what is guaranteed until its date, and a team option nothing", () => {
    const y = { leagueYear: "2027-28", salary: 44_886_930, guarantee: "non_guaranteed" as const, fullOn: "2027-07-15" };
    expect(securedSalary(deal([y]), y, "2027-01-20", CAL)).toBe(0);
    expect(securedSalary(deal([y]), y, "2027-07-15", CAL)).toBe(44_886_930);
    expect(securedSalary(deal([y]), { ...y, guarantee: "team_option" }, "2027-01-20", CAL)).toBe(0);
    expect(securedSalary(deal([y]), { ...y, guarantee: "player_option" }, "2027-01-20", CAL)).toBe(44_886_930);
  });
});

describe("a trade judged before and after January 8", () => {
  const league = (years: Contract["years"]): LeagueData => ({
    leagueYear: "2026-27",
    teams: [{ id: "AAA", name: "A" }, { id: "BBB", name: "B" }],
    contracts: [
      deal(years, { playerId: "out" }),
      deal([{ leagueYear: "2026-27", salary: 16_000_000, guarantee: "full" }], { playerId: "in", teamId: "BBB" }),
      ...["AAA", "BBB"].map((teamId) => deal([{ leagueYear: "2026-27", salary: 175_000_000, guarantee: "full" }], { playerId: `rest-${teamId}`, teamId })),
    ],
  });
  const trade = (date?: string) => ({
    teams: ["AAA", "BBB"],
    players: [{ playerId: "out", from: "AAA", to: "BBB" }, { playerId: "in", from: "BBB", to: "AAA" }],
    date,
  });
  const partial: Contract["years"] = [{ leagueYear: "2026-27", salary: 16_000_000, guarantee: "partial", guaranteed: 2_000_000 }];

  it("$16 million for $16 million is short in December and fine in January", () => {
    const v = validateTrade(league(partial), trade("2026-12-26"), C);
    expect(v.legal).toBe(false);
    const a = v.teams.find((t) => t.teamId === "AAA")!;
    expect(a.outgoingSalary).toBeLessThan(6_500_000);
    // His whole salary still comes off the team's books, and lands on the other's.
    expect(a.outgoingCapSalary).toBe(16_000_000);
    expect(v.teams.find((t) => t.teamId === "BBB")!.incomingSalary).toBe(16_000_000);
    expect(v.violations[0]!.reason).toMatch(/Test Player counts for \$6\.\d\dM of his \$16\.00M: the rest isn't guaranteed yet \(from Jan\. 8, 2027 all of it would count\)/);
    expect(v.checks.find((x) => x.ruleId === "not_guaranteed_outgoing")).toMatchObject({ ok: true, teamId: "AAA" });
    expect(validateTrade(league(partial), trade("2027-01-08"), C).legal).toBe(true);
    expect(validateTrade(league(partial), trade(), C).legal).toBe(true);
  });

  it("says nothing about a guaranteed player", () => {
    const v = validateTrade(league([{ leagueYear: "2026-27", salary: 16_000_000, guarantee: "full" }]), trade("2026-12-26"), C);
    expect(v.legal).toBe(true);
    expect(v.checks.some((x) => x.ruleId === "not_guaranteed_outgoing")).toBe(false);
  });

  it("cap room opens up by the whole salary that leaves", () => {
    expect(maxIncomingSalary(1_000_000, "below_cap", 5_000_000, C, { leaving: 16_000_000 }).maxIncoming).toBe(21_250_000);
  });
});
