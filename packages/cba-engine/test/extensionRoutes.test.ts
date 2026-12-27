import { describe, it, expect } from "vitest";
import { extensionRoutes, CALENDAR_2026_27 as CAL, type Contract, type ContractYear } from "../src/index";

// Josh Hart, Dec 26, 2026: $20,923,760 this season and a team option on
// the next. An extension signed in season has to start next season (Art. VII
// §7(a)(1)), so he can sign one only by turning the option down as part of it
// (§7(a)(2)(iii)), as Karl-Anthony Towns did on Dec 25.
const deal = (...years: [string, number, ContractYear["guarantee"]][]): Contract => ({
  playerId: "p",
  playerName: "P",
  teamId: "NYK",
  years: years.map(([leagueYear, salary, guarantee]) => ({ leagueYear, salary, guarantee })),
});
const option = deal(["2026-27", 20_000_000, "full"], ["2027-28", 22_000_000, "team_option"]);

describe("the ways a contract can be extended", () => {
  it("in season, a contract with an option next can be extended over it, for two to four seasons", () => {
    const [after, over] = extensionRoutes(option, "2026-12-26", CAL);
    expect(after).toMatchObject({ start: "2028-29", open: false, finalSalary: 22_000_000, seasonsLeft: 2, minYears: 1, maxYears: 3 });
    expect(over).toMatchObject({ start: "2027-28", open: true, finalSalary: 20_000_000, seasonsLeft: 1, minYears: 2, maxYears: 4 });
    expect(over!.overOption?.leagueYear).toBe("2027-28");
  });
  it("in the offseason both are open", () => {
    expect(extensionRoutes(option, "2026-09-15", CAL).map((r) => r.open)).toEqual([true, true]);
  });
  it("a guaranteed next season closes the door until July", () => {
    const routes = extensionRoutes(deal(["2026-27", 20_000_000, "full"], ["2027-28", 22_000_000, "full"]), "2026-12-26", CAL);
    expect(routes.map((r) => r.open)).toEqual([false]);
  });
  it("so does an option two seasons out", () => {
    const c = deal(["2026-27", 1, "full"], ["2027-28", 1, "full"], ["2028-29", 1, "player_option"]);
    expect(extensionRoutes(c, "2026-12-26", CAL).map((r) => [r.start, r.open])).toEqual([["2029-30", false], ["2028-29", false]]);
  });
  it("a contract in its last season extends from its end", () => {
    const routes = extensionRoutes(deal(["2026-27", 20_000_000, "full"]), "2026-12-26", CAL);
    expect(routes).toHaveLength(1);
    expect(routes[0]).toMatchObject({ start: "2027-28", open: true, minYears: 1, maxYears: 4 });
  });
  it("a rookie scale contract's two options are not turned down this way", () => {
    const c = deal(["2026-27", 1, "full"], ["2027-28", 1, "full"], ["2028-29", 1, "team_option"], ["2029-30", 1, "team_option"]);
    expect(extensionRoutes(c, "2026-12-26", CAL)).toHaveLength(1);
  });
});
