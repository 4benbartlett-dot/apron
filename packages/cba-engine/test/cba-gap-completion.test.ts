import { describe, expect, it } from "vitest";
import {
  apronSalaryForYear,
  apronTeamSalary,
  capSheet,
  designatedVeteranMaxPct,
  meetsHigherMaxCriteria,
  validateSecondRoundPickException,
  validateTrade,
  validateTwoWayContract,
} from "../src";
import { SEASON_2025_26 as C25 } from "../src/constants/2025-26";
import { SEASON_2026_27 as C26 } from "../src/constants/2026-27";
import { contract, filler, league } from "./_fixtures";
import type { Contract, Trade } from "../src";

describe("Art. VII §2(e) Apron Team Salary", () => {
  it("adds excluded performance bonuses and the 0/1-YOS free-agent minimum addback", () => {
    const rookieFa: Contract = {
      ...contract("rookie-fa", "AAA", 1_000_000, "2026-27"),
      yearsOfService: 0,
      signedAsFreeAgent: true,
      years: [
        {
          leagueYear: "2026-27",
          salary: 1_000_000,
          guarantee: "full",
          excludedPerformanceBonus: 400_000,
        },
      ],
    };
    const data = league([filler("AAA", 100_000_000, "2026-27"), rookieFa], "2026-27");
    const expected =
      100_000_000 +
      1_000_000 +
      400_000 +
      ((C26.minimumSalaries[2] ?? 0) - 1_000_000);

    expect(apronTeamSalary(data, "AAA", C26)).toBe(expected);
    expect(capSheet(data, "AAA", C26).apronSalary).toBe(expected);
  });

  // Dejounte Murray's contract carries $2,435,997 of unlikely bonuses. On
  // Dec 3, 2026 New Orleans traded him to Phoenix for Jalen Green, and the
  // trade's post-trade figure moved his Salary but left the bonuses on New
  // Orleans' side: its room under the first-apron hard cap read $2.4M short,
  // and Phoenix's under the second read $2.4M long.
  it("moves a traded player's unlikely bonuses with him", () => {
    const withBonus: Contract = {
      ...contract("bonus", "AAA", 30_000_000, "2026-27"),
      years: [{ leagueYear: "2026-27", salary: 30_000_000, guarantee: "full", excludedPerformanceBonus: 2_400_000 }],
    };
    const plain = contract("plain", "BBB", 31_000_000, "2026-27");
    const before = [filler("AAA", 150_000_000, "2026-27"), filler("BBB", 150_000_000, "2026-27"), withBonus, plain];
    const trade: Trade = {
      teams: ["AAA", "BBB"],
      players: [
        { playerId: "bonus", from: "AAA", to: "BBB" },
        { playerId: "plain", from: "BBB", to: "AAA" },
      ],
    };
    const after = league(
      before.map((k) => (k.playerId === "bonus" ? { ...k, teamId: "BBB" } : k.playerId === "plain" ? { ...k, teamId: "AAA" } : k)),
      "2026-27",
    );
    const v = validateTrade(league(before, "2026-27"), trade, C26);
    const post = (t: string) => v.teams.find((x) => x.teamId === t)!.postTradeSalary;
    expect(post("AAA")).toBe(apronTeamSalary(after, "AAA", C26));
    expect(post("BBB")).toBe(apronTeamSalary(after, "BBB", C26));
    expect(post("AAA")).toBe(181_000_000);
    expect(post("BBB")).toBe(182_400_000);
  });

  // Memphis signed Lawson Lovering, one year of service, to a 10-day on
  // Nov 27, 2026. The addback's ceiling is the "Minimum Player Salary" for
  // two years of service, which Art. I §1(kk)(iii) makes ten days of the
  // scale for a 10-Day Contract. The engine added the whole season's figure
  // and read Memphis $2.3M high against the apron; Spotrac's apron for
  // Memphis rose by $140,771 that day, ten days of $2,449,421.
  it("prorates the addback for a contract that covers part of the season", () => {
    const day = (yos: number) => (C26.minimumSalaries[yos] ?? 0) / 174;
    const tenDay: Contract = {
      ...contract("ten-day", "AAA", Math.round(day(1) * 10), "2026-27"),
      yearsOfService: 1,
      signedAsFreeAgent: true,
      paidDays: 10,
    };
    expect(tenDay.years[0]!.salary).toBe(125_581);
    expect(apronSalaryForYear(tenDay, C26)).toBe(140_771);
    expect(apronSalaryForYear(tenDay, C26)).toBe(Math.round(day(2) * 10));

    // (kk)(ii): signed with 133 days left, a rookie free agent's minimum
    // counts toward the apron at 133 days of the two-year figure.
    const restOfSeason: Contract = {
      ...contract("rookie-ros", "AAA", Math.round(day(0) * 133), "2026-27"),
      yearsOfService: 0,
      signedAsFreeAgent: true,
      paidDays: 133,
    };
    expect(apronSalaryForYear(restOfSeason, C26)).toBe(Math.round(day(2) * 133));

    // A veteran gets no addback, covered days or not.
    const vet: Contract = { ...tenDay, playerId: "vet", yearsOfService: 4 };
    expect(apronSalaryForYear(vet, C26)).toBe(vet.years[0]!.salary);
  });

  it("applies team-level §2(e) inclusions and exclusions explicitly", () => {
    const data = league([filler("AAA", 100_000_000, "2026-27")], "2026-27");
    expect(
      apronTeamSalary(data, "AAA", C26, {
        freeAgentAmounts: 20_000_000,
        requiredTenderAmounts: 3_000_000,
        incompleteRosterCharges: 2_000_000,
        section4lExcludedAmounts: 4_000_000,
      }),
    ).toBe(85_000_000);
  });
});

describe("trade matching edge cases wired to salary values", () => {
  it("BYC uses reduced matching value but removes the full cap salary from the sender", () => {
    const byc: Contract = { ...contract("byc", "AAA", 30_000_000), bycPriorSalary: 10_000_000 };
    const data = league([
      filler("AAA", 170_000_000),
      byc,
      filler("BBB", 150_000_000),
      contract("incoming", "BBB", 20_000_000),
    ]);
    const v = validateTrade(
      data,
      {
        teams: ["AAA", "BBB"],
        players: [
          { playerId: "byc", from: "AAA", to: "BBB" },
          { playerId: "incoming", from: "BBB", to: "AAA" },
        ],
      },
      C25,
    );
    const aaa = v.teams.find((t) => t.teamId === "AAA")!;
    expect(aaa.outgoingSalary).toBe(15_000_000);
    expect(aaa.outgoingCapSalary).toBe(30_000_000);
    expect(aaa.postTradeSalary).toBe(190_000_000);
  });

  // Art. VII §8(g) deems the average "only for purposes of determining
  // whether the acquiring Team has Room". An over-the-cap team matches at the
  // salary he is actually paid; a room team absorbs the average.
  const poison: Contract = {
    ...contract("poison", "BBB", 8_000_000),
    poisonPillExtensionSalaries: [30_000_000, 32_000_000, 34_000_000, 36_000_000],
  };
  const swap = (out: string, from: string) =>
    ({ teams: ["AAA", "BBB"], players: [{ playerId: out, from, to: "BBB" }, { playerId: "poison", from: "BBB", to: "AAA" }] });

  it("an over-the-cap team matches a poison-pill player at his actual salary", () => {
    const data = league([filler("AAA", 150_000_000), contract("out", "AAA", 30_000_000), filler("BBB", 120_000_000), poison]);
    const v = validateTrade(data, swap("out", "AAA"), C25);
    const aaa = v.teams.find((t) => t.teamId === "AAA")!;
    expect(aaa.incomingSalary).toBe(8_000_000);
    expect(aaa.incomingCapSalary).toBe(8_000_000);
    expect(v.checks.some((x) => x.ruleId === "poison_pill_incoming_value" && /actual/.test(x.reason))).toBe(true);
  });

  it("a team absorbing him into cap room counts the poison-pill average", () => {
    // AAA sits $60M under the cap and sends out $1M: only Room can take him.
    const data = league([filler("AAA", C25.salaryCap - 61_000_000), contract("tiny", "AAA", 1_000_000), filler("BBB", 120_000_000), poison]);
    const v = validateTrade(data, swap("tiny", "AAA"), C25);
    const aaa = v.teams.find((t) => t.teamId === "AAA")!;
    expect(aaa.matchingRule).toBe("cap_room_absorption");
    expect(aaa.incomingSalary).toBe(28_000_000);
    expect(aaa.incomingCapSalary).toBe(8_000_000);
  });

  it("a below-cap team the average doesn't fit can still match at the actual salary", () => {
    // $5M of room + $7M out: Room can't hold the $28M average, but 200% + $250K matching holds $8M.
    const data = league([filler("AAA", C25.salaryCap - 12_000_000), contract("mid", "AAA", 7_000_000), filler("BBB", 120_000_000), poison]);
    const v = validateTrade(data, swap("mid", "AAA"), C25);
    const aaa = v.teams.find((t) => t.teamId === "AAA")!;
    expect(aaa.incomingSalary).toBe(8_000_000);
    expect(v.checks.find((x) => x.ruleId === "salary_matching" && x.teamId === "AAA")?.ok).toBe(true);
  });

  it("removes the $250k matching allowance when post-trade apron salary exceeds the first apron", () => {
    const data = league([
      filler("AAA", 186_000_000),
      contract("out", "AAA", 5_000_000),
      filler("BBB", 130_000_000),
      contract("in", "BBB", 10_200_000),
    ]);
    const v = validateTrade(
      data,
      {
        teams: ["AAA", "BBB"],
        players: [
          { playerId: "out", from: "AAA", to: "BBB" },
          { playerId: "in", from: "BBB", to: "AAA" },
        ],
      },
      C25,
    );
    expect(v.teams.find((t) => t.teamId === "AAA")!.maxIncomingAllowed).toBe(10_000_000);
    expect(v.violations.some((x) => x.ruleId === "salary_matching")).toBe(true);
  });
});

describe("transaction-restriction hard-cap consequences", () => {
  it("row H: aggregating down through the second apron is legal but hard-caps at 2A", () => {
    const data = league(
      [
        contract("a1", "AAA", 12_000_000, "2026-27"),
        contract("a2", "AAA", 12_000_000, "2026-27"),
        contract("a3", "AAA", 199_000_000, "2026-27"),
        contract("b1", "BBB", 20_000_000, "2026-27"),
        contract("b2", "BBB", 160_000_000, "2026-27"),
      ],
      "2026-27",
    );
    const v = validateTrade(
      data,
      {
        teams: ["AAA", "BBB"],
        players: [
          { playerId: "a1", from: "AAA", to: "BBB" },
          { playerId: "a2", from: "AAA", to: "BBB" },
          { playerId: "b1", from: "BBB", to: "AAA" },
        ],
      },
      C26,
    );
    expect(v.legal).toBe(true);
    expect(v.checks.some((x) => x.ruleId === "hard_cap_second_apron_aggregation" && x.ok)).toBe(true);
  });

  it("does NOT aggregate a below-apron 2-for-2 that each fit a single Standard TPE (+$250k)", () => {
    // AAA (over cap, below the first apron) sends two $10M players and takes
    // back $10.2M + $9.8M. Each incoming fits its matched outgoing player's own
    // Standard TPE ($10.25M ceiling), so NO aggregation — no second-apron cap.
    const data = league([
      filler("AAA", 150_000_000),
      contract("a1", "AAA", 10_000_000),
      contract("a2", "AAA", 10_000_000),
      contract("b1", "BBB", 10_200_000),
      contract("b2", "BBB", 9_800_000),
    ]);
    const v = validateTrade(
      data,
      {
        teams: ["AAA", "BBB"],
        players: [
          { playerId: "a1", from: "AAA", to: "BBB" },
          { playerId: "a2", from: "AAA", to: "BBB" },
          { playerId: "b1", from: "BBB", to: "AAA" },
          { playerId: "b2", from: "BBB", to: "AAA" },
        ],
      },
      C26,
    );
    expect(v.legal).toBe(true);
    expect(v.checks.some((x) => x.ruleId === "hard_cap_second_apron_aggregation")).toBe(false);
  });

  it("row I: sending cash while ending below 2A is legal but hard-caps at 2A", () => {
    const data = league([
      filler("AAA", 200_000_000),
      contract("out", "AAA", 10_000_000),
      filler("BBB", 130_000_000),
      contract("in", "BBB", 7_000_000),
    ]);
    const v = validateTrade(
      data,
      {
        teams: ["AAA", "BBB"],
        players: [
          { playerId: "out", from: "AAA", to: "BBB" },
          { playerId: "in", from: "BBB", to: "AAA" },
        ],
        cash: [{ from: "AAA", to: "BBB", amount: 500_000 }],
      },
      C25,
    );
    expect(v.legal).toBe(true);
    expect(v.checks.some((x) => x.ruleId === "hard_cap_second_apron_cash" && x.ok)).toBe(true);
  });

  it("§6(j)(4)(ii): outside Dec. 15-deadline, three-for-one aggregation cannot include two minimum players", () => {
    const min0 = C25.minimumSalaries[0]!;
    const min1 = C25.minimumSalaries[1]!;
    const a1: Contract = { ...contract("min0", "AAA", min0), yearsOfService: 0, minimumSalary: true };
    const a2: Contract = { ...contract("min1", "AAA", min1), yearsOfService: 1, minimumSalary: true };
    const data = league([
      filler("AAA", 150_000_000),
      a1,
      a2,
      contract("mid", "AAA", 10_000_000),
      filler("BBB", 130_000_000),
      contract("target", "BBB", 12_000_000),
    ]);
    const trade: Trade = {
      teams: ["AAA", "BBB"],
      players: [
        { playerId: "min0", from: "AAA", to: "BBB" },
        { playerId: "min1", from: "AAA", to: "BBB" },
        { playerId: "mid", from: "AAA", to: "BBB" },
        { playerId: "target", from: "BBB", to: "AAA" },
      ],
    };
    const v = validateTrade(data, trade, C25);
    expect(v.violations.some((x) => x.ruleId === "minimum_traded_player_aggregation")).toBe(true);
    expect(validateTrade(data, { ...trade, timing: "dec15_to_deadline" }, C25).violations.some((x) => x.ruleId === "minimum_traded_player_aggregation")).toBe(false);
  });
});

describe("new callable rule helpers", () => {
  it("validates second-round-pick exception structures", () => {
    const ok = validateSecondRoundPickException(
      {
        guaranteedSeasons: 3,
        hasTeamOption: true,
        firstYearSalaryPlusUnlikelyBonuses: C26.minimumSalaries[2]!,
        secondYearSalaryPlusUnlikelyBonuses: C26.minimumSalaries[2]!,
      },
      C26,
    );
    expect(ok.legal).toBe(true);
    expect(validateSecondRoundPickException({ ...ok, guaranteedSeasons: 2, hasTeamOption: false, firstYearSalaryPlusUnlikelyBonuses: 1, secondYearSalaryPlusUnlikelyBonuses: 1 }, C26).legal).toBe(false);
  });

  it("validates core two-way limits", () => {
    expect(validateTwoWayContract({ yearsOfService: 2, seasons: 1, currentTeamTwoWays: 2 }, C26).legal).toBe(true);
    expect(validateTwoWayContract({ yearsOfService: 4, seasons: 1, currentTeamTwoWays: 0 }, C26).legal).toBe(false);
    expect(validateTwoWayContract({ yearsOfService: 3, seasons: 2, currentTeamTwoWays: 0 }, C26).legal).toBe(false);
  });

  it("models Higher Max / designated veteran gates from honors and service", () => {
    const met = meetsHigherMaxCriteria({ mostRecentSeason: 2026, allNbaSeasons: [2026] });
    expect(met).toBe(true);
    expect(designatedVeteranMaxPct({ kind: "contract", yearsOfService: 8, remainedWithOriginalTeamThroughFirstFourYears: true, higherMaxCriteriaMet: met })).toBe(0.35);
    expect(designatedVeteranMaxPct({ kind: "contract", yearsOfService: 8, remainedWithOriginalTeamThroughFirstFourYears: false, higherMaxCriteriaMet: met })).toBe(0.3);
  });

  // The check used to ask for eight or nine Years of Service whichever way
  // the 35% was reached. That is the free agent's rule, Art. II §7(a)(ii). An
  // extension is signed a year or two earlier, so Art. II §7(c)(ii) asks for
  // seven or eight "at the time the Extension is executed", with one or two
  // seasons left: a player entering his eighth season was told he had a year
  // to wait.
  it("counts service for a designated veteran extension a year earlier than for a free agent", () => {
    const star = { remainedWithOriginalTeamThroughFirstFourYears: true, higherMaxCriteriaMet: true };
    expect(designatedVeteranMaxPct({ kind: "extension", yearsOfService: 7, seasonsRemaining: 2, ...star })).toBe(0.35);
    expect(designatedVeteranMaxPct({ kind: "extension", yearsOfService: 8, seasonsRemaining: 1, ...star })).toBe(0.35);
    expect(designatedVeteranMaxPct({ kind: "extension", yearsOfService: 9, seasonsRemaining: 1, ...star })).toBe(0.3);
    expect(designatedVeteranMaxPct({ kind: "extension", yearsOfService: 7, seasonsRemaining: 3, ...star })).toBe(0.3);
    expect(designatedVeteranMaxPct({ kind: "contract", yearsOfService: 7, ...star })).toBe(0.3);
    expect(designatedVeteranMaxPct({ kind: "contract", yearsOfService: 9, ...star })).toBe(0.35);
  });
});
