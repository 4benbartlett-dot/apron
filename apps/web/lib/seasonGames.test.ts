import { describe, it, expect } from "vitest";
import { SEASON_2027 } from "@apron/data";
import { regularSeasonGames, recordsOf } from "../../../packages/data/scripts/season-games.mjs";
import { TEAM_IDS } from "@/lib/league";

// Dec 18, 2026: Basketball-Reference's schedule had 1,231 games. The extra one
// was the NBA Cup final (Dec 11, San Antonio 84, Boston 94), which is in no
// team's record. It is marked "NBA Cup" like the Cup games that do count, so
// Boston read 20-8 against the 19-8 in the same site's standings, and the
// league's wins summed to 1,231.
describe("the schedule is 82 games a team, and the Cup final is not one of them", () => {
  const final = { date: "2026-12-11", away: "SAS", home: "BOS", awayPts: 84, homePts: 94, remarks: "NBA Cup" };
  const page = [...SEASON_2027.games.map((g) => ({ ...g, remarks: "" })), final];

  it("the file on disk is 1,230 games, 82 for every team, and the final is not in it", () => {
    expect(SEASON_2027.games).toHaveLength(1230);
    const n = new Map<string, number>();
    for (const g of SEASON_2027.games) for (const t of [g.away, g.home]) n.set(t, (n.get(t) ?? 0) + 1);
    for (const t of TEAM_IDS) expect(n.get(t), t).toBe(82);
    expect(SEASON_2027.games.some((g) => g.date === final.date && g.home === "BOS" && g.away === "SAS")).toBe(false);
  });

  it("sets aside the one Cup game that gives both its teams an 83rd", () => {
    const { games, dropped, problems } = regularSeasonGames(page);
    expect(problems).toEqual([]);
    expect(dropped).toEqual([final]);
    expect(games).toHaveLength(1230);
    expect(recordsOf(games).BOS).toEqual({ w: SEASON_2027.ratings.BOS!.w, l: SEASON_2027.ratings.BOS!.l });
  });

  it("keeps a Cup game that is one of a team's 82", () => {
    const marked = SEASON_2027.games.map((g, i) => ({ ...g, remarks: i % 9 === 0 ? "NBA Cup" : "" }));
    const { dropped, problems } = regularSeasonGames(marked);
    expect(dropped).toEqual([]);
    expect(problems).toEqual([]);
  });

  it("says so when an extra game is not the Cup's", () => {
    const { problems } = regularSeasonGames([...SEASON_2027.games, { ...final, remarks: "" }]);
    expect(problems.sort()).toEqual(["BOS has 83 games, not 82", "SAS has 83 games, not 82"]);
  });
});
