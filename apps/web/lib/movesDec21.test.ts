import { describe, it, expect } from "vitest";
import { salaryForYear, tradeableOn } from "@apron/cba-engine";
import { AMENDED_CONTRACTS, LEAGUE_RULINGS, PICK_FORFEITURES, TRANSACTIONS, firstEncumbranceOf, hasAcquiredFirst } from "@apron/data";
import { BASE_CONTRACTS, C, YEAR, deadMoneyOf, judgeWithExceptions, leagueData, normName, sessionHardCapLevels, tpeLedger, type Move } from "@/lib/league";
import { buildRulingCard } from "@/lib/newsDay";
import { explainBlocked } from "@/lib/tradeFix";
import { ruleOnBaseTrade } from "@/lib/verdict";
import pages from "../../../packages/data/src/spotrac-cap-hits-2027.json";

// Dec 19, 2026: the league found that Milwaukee had promised Gary Trent Jr. a
// bigger contract a year before it could, and paid it. It took the Bucks' own
// 2031 and 2032 firsts and cut his four-year contract to one season, with the
// other three left on their books.

const live = (name: string) => BASE_CONTRACTS.find((c) => !c.deadMoney && normName(c.playerName) === normName(name))!;
const swap = (date: string, a: string[], b: string[]) => {
  const [x, y] = [live(a[0]!).teamId, live(b[0]!).teamId];
  return {
    teams: [x, y],
    players: [
      ...a.map((n) => ({ playerId: live(n).playerId, from: x, to: y })),
      ...b.map((n) => ({ playerId: live(n).playerId, from: y, to: x })),
    ],
    picks: [],
    date,
  };
};

describe("the Bucks ruling", () => {
  const ruling = LEAGUE_RULINGS.find((r) => r.id === "2026-12-19-mil-circumvention")!;

  it("takes Milwaukee's own 2031 and 2032 firsts, and leaves it Miami's 2031", () => {
    expect(PICK_FORFEITURES.filter((f) => f.team === "MIL").map((f) => [f.year, f.round, f.origin])).toEqual([[2031, 1, "MIL"], [2032, 1, "MIL"]]);
    for (const y of [2031, 2032]) expect(firstEncumbranceOf("MIL", y)?.status, String(y)).toBe("forfeited");
    expect(firstEncumbranceOf("MIL", 2033)).toBeUndefined();
    expect(hasAcquiredFirst("MIL", 2031)).toBe(true);
    expect(hasAcquiredFirst("MIL", 2032)).toBe(false);
  });

  it("Trent's contract ends with this season, at the salary he signed for", () => {
    const c = live("Gary Trent Jr.");
    expect(c.teamId).toBe("MIL");
    expect(salaryForYear(c, YEAR)).toBe(15_200_000);
    expect(c.years.at(-1)!.leagueYear).toBe(YEAR);
  });

  it("the other three seasons are dead money, and add up to the rest of $64 million", () => {
    const dead = BASE_CONTRACTS.find((c) => c.deadMoney && c.teamId === "MIL" && c.playerName === "Gary Trent Jr.")!;
    expect(dead.years.map((y) => [y.leagueYear, y.salary])).toEqual([["2027-28", 16_400_000], ["2028-29", 16_400_000], ["2029-30", 16_000_000]]);
    expect(15_200_000 + dead.years.reduce((n, y) => n + y.salary, 0)).toBe(64_000_000);
    // Spotrac's 2027-28 page has taken him off the active list.
    expect(JSON.stringify(pages)).not.toContain("Gary Trent Jr.");
  });

  it("Milwaukee can't trade him on any day, whatever comes back", () => {
    const c = live("Gary Trent Jr.");
    expect(tradeableOn(c, "2027-02-11")).toBe(false);
    const r = ruleOnBaseTrade(swap("2027-02-11", ["Gary Trent Jr."], ["Grayson Allen"]));
    expect(r.legal).toBe(false);
    expect(r.verdict.violations.some((v) => /the league's Dec 19 ruling on how he was signed bars the Milwaukee Bucks/.test(v.reason))).toBe(true);
  });

  it("the card quotes every penalty and works out the picks and the dead money", () => {
    const card = buildRulingCard(ruling);
    expect(card.subhead).toBe("2 firsts, 2031–2032 · $15.0M fine · Horst and Newton suspended");
    expect(card.ruling!.penalties).toHaveLength(ruling.penalties.length);
    const text = card.checks.map((c) => c.text).join("\n");
    expect(text).toMatch(/Years without a first: 2027, 2029 and 2032/);
    // Hoops Rumors, Dec 19: $37.7 million, then $37.3 million, with Lillard's.
    expect(text).toMatch(/\$37\.7M in 2028-29 and \$37\.3M in 2029-30/);
    expect(text).not.toMatch(/No cap-sheet change/);
  });

  it("every contract the league has cut short is on the sheet that way", () => {
    for (const a of AMENDED_CONTRACTS) {
      expect(live(a.person)?.playerId, a.person).toBe(a.playerId);
      expect(BASE_CONTRACTS.some((c) => c.deadMoney && c.teamId === a.team && c.playerName === a.person), a.person).toBe(true);
    }
  });
});

// Indiana signed Blake Wesley on Dec 20 for the rest of the season. The sheet
// read each player's newest signing only, so the Clippers' charge for the ten
// days they paid him in October went away the same day.
describe("a 10-day stays on the books when the player signs somewhere else", () => {
  it("Wesley is Indiana's, and the Clippers still carry his ten days", () => {
    expect(live("Blake Wesley").teamId).toBe("IND");
    // His coach announced it on the 19th and he signed on the 20th, with 113
    // of the season's 174 days left. The feed had it once for each day.
    expect(salaryForYear(live("Blake Wesley"), YEAR)).toBe(Math.round((C.minimumSalaries[2]! / 174) * 113));
    expect(TRANSACTIONS.filter((t) => t.player === "Blake Wesley" && /Indiana/.test(t.detail)).map((t) => t.date)).toEqual(["Dec 20, 2026"]);
    const ten = deadMoneyOf(BASE_CONTRACTS, "LAC").filter((c) => c.playerName === "Blake Wesley");
    expect(ten.map((c) => salaryForYear(c, YEAR))).toEqual([Math.round((C.minimumSalaries[2]! / 174) * 10)]);
  });
});

// A team's side of a trade is not one sum. "Expanded" replaces one or more
// players with one or more (Art. VII §6(j)(1)(iv)), and a team can use it more
// than once in a trade. The board tries that after a standing trade exception
// and before a signing exception.
describe("a side matched in parts", () => {
  it("New Orleans can bring back Sabonis for Green alone and send Mathurin in the same trade", () => {
    // Green was acquired Dec 3, so he can't be added to Mathurin until Feb 3.
    // He doesn't need to be: his own salary allows $45.6 million back.
    const r = ruleOnBaseTrade(swap("2026-12-24", ["Jalen Green", "Bennedict Mathurin"], ["Domantas Sabonis"]));
    expect(r.legal).toBe(true);
    const nop = r.verdict.teams.find((t) => t.teamId === "NOP")!;
    expect(nop.pieces!.map((p) => [p.outNames, p.inNames])).toEqual([[["Jalen Green"], ["Domantas Sabonis"]], [["Bennedict Mathurin"], []]]);
    // It costs what the expanded exception costs.
    expect(r.verdict.hardCaps.some((h) => h.teamId === "NOP" && h.row === "E")).toBe(true);
  });

  it("but not Paul George, who is more than either can bring back", () => {
    const r = ruleOnBaseTrade(swap("2026-12-24", ["Jalen Green", "Herbert Jones"], ["Paul George"]));
    expect(r.legal).toBe(false);
  });
});

// Until Dec 21 a trade exception was tried only when the salaries didn't
// match. Oklahoma City sending Nique Clifford (acquired Nov 8) and a teammate
// for one player matched as a sum it couldn't make, and read Blocked with
// $17.7 million of exception standing. The Daily had asked about four of them.
describe("a trade exception takes a player the team can't combine salaries for", () => {
  it("Oklahoma City takes Hendricks into an exception, so nothing is combined for him", () => {
    const r = ruleOnBaseTrade(swap("2026-12-22", ["Thomas Sorber", "Nique Clifford"], ["Taylor Hendricks"]));
    expect(r.legal).toBe(true);
    expect(r.trade.tpeUse!.OKC!.amount).toBe(salaryForYear(live("Taylor Hendricks"), YEAR));
    expect(r.verdict.checks.some((c) => c.ruleId === "no_aggregate")).toBe(false);
  });

  it("an exception from a sign-and-trade is marked (row J), and only those are", () => {
    const marked = Object.values(tpeLedger([])).flat().filter((s) => s.signAndTrade).map((s) => `${s.team} ${s.label}`).sort();
    expect(marked).toEqual(["DEN Peyton Watson TPE", "LAC John Collins TPE", "UTA Walker Kessler TPE"]);
  });

  it("using one caps the team at the second apron for the session", () => {
    const c = live("Cody Williams");
    const from = c.teamId;
    const watson = tpeLedger([]).DEN!.find((s) => s.signAndTrade)!;
    const { trade, verdict } = judgeWithExceptions(
      leagueData(BASE_CONTRACTS),
      { teams: ["DEN", from], players: [{ playerId: c.playerId, from, to: "DEN" }], date: "2026-12-22" },
      [],
    );
    expect(verdict.legal).toBe(true);
    expect(trade.tpeUse!.DEN).toMatchObject({ label: watson.label, signAndTrade: true });
    expect(verdict.hardCaps.find((h) => h.teamId === "DEN" && h.row === "J")!.level).toBe("second_apron");
    const move = { kind: "trade", id: "t", players: [{ playerId: c.playerId, to: "DEN" }], tpeUse: trade.tpeUse } as unknown as Move;
    expect(sessionHardCapLevels([move]).DEN?.[YEAR]).toBe("second_apron");
  });
});

describe("the suggested fix for a frozen player", () => {
  it("says to wait only when there is a date to wait for", () => {
    const fix = (a: string, b: string, date: string) => {
      const r = ruleOnBaseTrade(swap(date, [a], [b]));
      return explainBlocked(r.verdict, [], C).fixes.join(" ");
    };
    expect(fix("Gary Trent Jr.", "Grayson Allen", "2026-12-22")).toMatch(/Drop Gary Trent Jr\. from the deal: this freeze has no date when it lifts/);
    expect(fix("Austin Reaves", "Grayson Allen", "2026-12-22")).toMatch(/wait out the date in the verdict/);
  });
});
