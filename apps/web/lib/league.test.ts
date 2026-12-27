import { describe, it, expect } from "vitest";
import { applyMove, YEAR, CALENDAR, IN_SEASON, SIM_DATE, type Move } from "@/lib/league";
import { regularSeasonDays, seasonDaysLeft, seasonGuaranteedFrom, type Contract } from "@apron/cba-engine";
import { sanitizeMoves } from "@/lib/moveGuard";

/** The share of a season's non-guaranteed salary a player keeps if waived on
 * the sim's day: nothing out of season, all of it from Jan. 10, and otherwise
 * the days he has been paid for plus two on waivers (see computeWaive). */
const earnedShare = () => {
  if (!IN_SEASON) return 0;
  if (SIM_DATE >= seasonGuaranteedFrom(CALENDAR)) return 1;
  const days = regularSeasonDays(CALENDAR);
  return Math.min(days, days - seasonDaysLeft(SIM_DATE, CALENDAR) + 1 + 2) / days;
};

const c = (
  playerId: string,
  teamId: string,
  salary: number,
  leagueYear = "2025-26",
): Contract => ({
  playerId,
  playerName: playerId,
  teamId,
  years: [{ leagueYear, salary, guarantee: "full" }],
});
const yr = (out: Contract[], id: string, ly: string) =>
  out.find((x) => x.playerId === id)?.years.find((y) => y.leagueYear === ly);

describe("applyMove: sign", () => {
  it("generates multi-year rows with 5% raises and keeps past seasons", () => {
    const move: Move = { kind: "sign", label: "", playerId: "p", playerName: "p", teamId: "BOS", salary: 10_000_000, years: 3 };
    const out = applyMove([c("p", "BOS", 8_000_000)], move);
    expect(yr(out, "p", YEAR)?.salary).toBe(10_000_000);
    expect(yr(out, "p", "2027-28")?.salary).toBe(10_500_000); // +5%
    expect(yr(out, "p", "2028-29")?.salary).toBe(11_000_000);
    expect(yr(out, "p", "2025-26")?.salary).toBe(8_000_000); // past season kept
  });
  it("flags base-year comp only on a >20% raise that keeps the team over the cap", () => {
    // Big raise but tiny team salary (below cap) -> NOT base-year.
    const belowCap = applyMove([c("p", "BOS", 5_000_000)], { kind: "sign", label: "", playerId: "p", playerName: "p", teamId: "BOS", salary: 20_000_000, years: 1 });
    expect(belowCap.find((x) => x.playerId === "p")?.bycPriorSalary).toBeUndefined();
  });
});

describe("applyMove: sign_trade enforces the 3-year minimum", () => {
  it("builds at least 3 seasons with 8% raises", () => {
    const out = applyMove([c("fa2", "OLD", 20_000_000)], {
      kind: "sign_trade",
      label: "",
      playerId: "fa2",
      playerName: "fa2",
      toTeam: "NEW",
      salary: 10_000_000,
      years: 1, // below the CBA floor — must be raised to 3
      fromTeam: "OLD",
    });
    const p = out.find((x) => x.playerId === "fa2")!;
    const future = p.years.filter((y) => y.leagueYear >= YEAR);
    expect(future.length).toBe(3);
    expect(future[1]!.salary).toBe(10_800_000); // +8%
  });
});

describe("applyMove: extension trade freeze (CBA §8(f)(i))", () => {
  const base = (): Contract => ({ playerId: "x2", playerName: "x2", teamId: "BOS", years: [{ leagueYear: YEAR, salary: 20_000_000, guarantee: "full" }] });
  it("freezes when the extension exceeds extend-and-trade limits (>120% raise)", () => {
    const out = applyMove([base()], { kind: "extend", label: "", playerId: "x2", playerName: "x2", salary: 30_000_000, years: 2 });
    expect(out[0]!.restriction).toMatch(/extended/i);
  });
  it("freezes when the extended contract covers 5+ seasons", () => {
    const out = applyMove([base()], { kind: "extend", label: "", playerId: "x2", playerName: "x2", salary: 21_000_000, years: 4 });
    expect(out[0]!.restriction).toMatch(/extended/i);
  });
  it("does NOT freeze a modest extension within extend-and-trade limits", () => {
    const out = applyMove([base()], { kind: "extend", label: "", playerId: "x2", playerName: "x2", salary: 22_000_000, years: 2 });
    expect(out[0]!.restriction).toBeUndefined();
  });
});

describe("applyMove: extend", () => {
  it("appends extension years after the current last year with 8% raises", () => {
    const p: Contract = { playerId: "x", playerName: "x", teamId: "BOS", years: [{ leagueYear: YEAR, salary: 20_000_000, guarantee: "full" }] };
    const out = applyMove([p], { kind: "extend", label: "", playerId: "x", playerName: "x", salary: 25_000_000, years: 2 });
    expect(yr(out, "x", "2027-28")?.salary).toBe(25_000_000);
    expect(yr(out, "x", "2028-29")?.salary).toBe(27_000_000); // +8%
    expect(yr(out, "x", YEAR)?.salary).toBe(20_000_000); // current year untouched
  });
});

// The board refused Josh Hart an extension until Dec 26, 2026: his 2027-28
// team option read as a season he was signed for, and an in-season extension
// has to start next season. Turning the option down is part of the deal.
describe("applyMove: extend over an option (Art. VII §7(a)(2)(iii))", () => {
  const p = (): Contract => ({
    playerId: "x",
    playerName: "x",
    teamId: "NYK",
    years: [
      { leagueYear: YEAR, salary: 20_000_000, guarantee: "full" },
      { leagueYear: "2027-28", salary: 22_000_000, guarantee: "team_option" },
    ],
  });
  const extend = (over: object) => applyMove([p()], { kind: "extend", label: "", playerId: "x", playerName: "x", salary: 25_000_000, years: 2, ...over });
  it("starts in the option season, which comes off the contract", () => {
    const out = extend({ overOption: true });
    expect(out[0]!.years).toEqual([
      { leagueYear: YEAR, salary: 20_000_000, guarantee: "full" },
      { leagueYear: "2027-28", salary: 25_000_000, guarantee: "full" },
      { leagueYear: "2028-29", salary: 27_000_000, guarantee: "full" },
    ]);
  });
  it("without it, the option is picked up and the new seasons follow", () => {
    const out = extend({});
    expect(out[0]!.years.map((y) => [y.leagueYear, y.salary, y.guarantee])).toEqual([
      [YEAR, 20_000_000, "full"],
      ["2027-28", 22_000_000, "full"],
      ["2028-29", 25_000_000, "full"],
      ["2029-30", 27_000_000, "full"],
    ]);
  });
  it("the trade freeze is measured from the season before the option", () => {
    // 120% of $20M is $24M; of the $22M option it would be $26.4M.
    expect(extend({ overOption: true })[0]!.restriction).toMatch(/extended/i);
    expect(extend({})[0]!.restriction).toBeUndefined();
  });
  it("a saved move keeps the choice", () => {
    const m = { kind: "extend", label: "", playerId: "x", playerName: "x", salary: 25_000_000, years: 2 };
    expect(sanitizeMoves([{ ...m, overOption: true }, m, { ...m, overOption: "yes" }])).toEqual([{ ...m, overOption: true }, m]);
  });
});

describe("applyMove: renounce is a no-op on contracts (never waives)", () => {
  it("leaves the player's salary intact", () => {
    const out = applyMove([c("y", "BOS", 5_000_000, YEAR)], { kind: "renounce", label: "", playerId: "y", playerName: "y", team: "BOS" });
    expect(yr(out, "y", YEAR)?.salary).toBe(5_000_000);
  });
});

describe("applyMove: waive creates dead money and clears trade-derived flags", () => {
  it("keeps guaranteed money on the books as dead money, flags cleared", () => {
    const p: Contract = { ...c("z", "BOS", 5_000_000, YEAR), noAggregate: true, restriction: "x", bycPriorSalary: 3_000_000 };
    const out = applyMove([p], { kind: "waive", label: "", playerId: "z" });
    // Still owed — the charge just moves from the roster to dead money.
    expect(out[0]!.deadMoney).toBe(true);
    expect(yr(out, "z", YEAR)?.salary).toBe(5_000_000);
    expect(out[0]!.noAggregate).toBeUndefined();
    expect(out[0]!.restriction).toBeUndefined();
    expect(out[0]!.bycPriorSalary).toBeUndefined();
  });
  it("stretches what can be stretched when asked (Art. VII §7(d)(6))", () => {
    const deal: Contract = {
      playerId: "z",
      playerName: "z",
      teamId: "BOS",
      years: [
        { leagueYear: YEAR, salary: 6_000_000, guarantee: "full" },
        { leagueYear: "2027-28", salary: 6_000_000, guarantee: "full" },
      ],
    };
    const out = applyMove([deal], { kind: "waive", label: "", playerId: "z", stretch: true });
    expect(out[0]!.deadMoney).toBe(true);
    if (SIM_DATE > CALENDAR.stretchDeadline) {
      expect(out[0]!.years.map((y) => y.salary)).toEqual([6_000_000, 2_000_000, 2_000_000, 2_000_000]); // this one, then $6M / (2 × 1 + 1)
    } else {
      expect(out[0]!.years.map((y) => y.salary)).toEqual([2_400_000, 2_400_000, 2_400_000, 2_400_000, 2_400_000]); // $12M / (2 × 2 + 1)
    }
  });
  // Out of season a non-guaranteed contract is a clean cut. In season the
  // player keeps the days he has been paid for (Uniform Player Contract ¶16),
  // which is what the Thunder owed Dalen Terry: the test follows the calendar.
  it("a non-guaranteed contract leaves only what he has earned: nothing in the offseason, his days in season", () => {
    const ng: Contract = { playerId: "n", playerName: "n", teamId: "BOS", years: [{ leagueYear: YEAR, salary: 2_000_000, guarantee: "non_guaranteed" }] };
    const out = applyMove([ng], { kind: "waive", label: "", playerId: "n" });
    const owed = Math.round(2_000_000 * earnedShare());
    if (owed === 0) expect(out).toHaveLength(0);
    else {
      expect(out).toHaveLength(1);
      expect(out[0]!.deadMoney).toBe(true);
      expect(out[0]!.years).toEqual([{ leagueYear: YEAR, salary: owed, guarantee: "full" }]);
    }
  });
});

describe("applyMove: sign_trade with a return package", () => {
  it("adds the FA to the acquirer and sends the return players to the old team", () => {
    const fa = c("fa", "OLD", 20_000_000); // a real FA (2025-26 only)
    const back = { ...c("r1", "NEW", 15_000_000, YEAR), bycPriorSalary: 5_000_000 };
    const out = applyMove([fa, back], {
      kind: "sign_trade",
      label: "",
      playerId: "fa",
      playerName: "fa",
      toTeam: "NEW",
      salary: 20_000_000,
      fromTeam: "OLD",
      returnPlayers: ["r1"],
    });
    const signed = out.find((x) => x.playerId === "fa")!;
    expect(signed.teamId).toBe("NEW");
    expect(yr(out, "fa", YEAR)?.salary).toBe(20_000_000);
    expect(signed.restriction).toBeTruthy(); // S&T acquisition is trade-restricted
    const ret = out.find((x) => x.playerId === "r1")!;
    expect(ret.teamId).toBe("OLD");
    expect(ret.noAggregate).toBe(true);
    expect(ret.bycPriorSalary).toBeUndefined();
  });
});

describe("applyMove: trade", () => {
  it("moves the player, sets noAggregate, and clears base-year comp", () => {
    const p: Contract = { ...c("t", "BOS", 5_000_000, YEAR), bycPriorSalary: 3_000_000 };
    const out = applyMove([p], { kind: "trade", label: "", players: [{ playerId: "t", to: "LAL" }] });
    expect(out[0]!.teamId).toBe("LAL");
    expect(out[0]!.noAggregate).toBe(true);
    expect(out[0]!.bycPriorSalary).toBeUndefined();
  });
});
