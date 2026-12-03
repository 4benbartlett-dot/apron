import { describe, expect, it } from "vitest";
import { DATA_AS_OF, LEAGUE_RULINGS, SEASON_2027 } from "@apron/data";
import { TEAM_IDS } from "./league";
import { lastFiling, monitoringOn, resultsOf, teamForm } from "./teamPage";

describe("what the team page reads off the season and the feed", () => {
  it("a team's results add up to the record printed beside them", () => {
    // The form strip is drawn from the game list and the record from
    // Basketball-Reference's table. Two sources on one card: they have to agree.
    for (const t of TEAM_IDS) {
      const r = SEASON_2027.ratings[t];
      if (!r) continue;
      const all = resultsOf(t);
      expect([t, all.filter((x) => x === "W").length, all.filter((x) => x === "L").length]).toEqual([t, r.w, r.l]);
    }
  });

  it("a streak is the run the results end on", () => {
    const g = (home: string, away: string, homePts?: number, awayPts?: number) => ({ date: "2026-11-01", home, away, homePts, awayPts });
    const games = [
      g("AAA", "BBB", 100, 90),
      g("BBB", "AAA", 100, 90),
      g("AAA", "BBB", 101, 99),
      g("BBB", "AAA", 90, 95),
      g("AAA", "BBB"), // on the schedule, not played
    ];
    expect(teamForm("AAA", 10, games)).toEqual({ last: ["W", "L", "W", "W"], streak: { kind: "W", n: 2 } });
    expect(teamForm("BBB", 2, games)).toEqual({ last: ["L", "L"], streak: { kind: "L", n: 2 } });
    expect(teamForm("CCC", 10, games)).toEqual({ last: [], streak: null });
  });

  it("every team's last filing is on or before the data's date", () => {
    for (const t of TEAM_IDS) {
      const f = lastFiling(t, DATA_AS_OF);
      expect(f, t).not.toBeNull();
      expect(f!.days, t).toBeGreaterThanOrEqual(0);
      expect(f!.row.detail, t).toContain(`(${t})`);
    }
  });

  it("a filing dated after the day asked about is not counted", () => {
    const rows = [
      { player: "B", pos: "G", date: "Dec 05, 2026", type: "Signing", detail: "Signed with Utah Jazz (UTA)" },
      { player: "A", pos: "G", date: "Nov 30, 2026", type: "Release", detail: "Waived by Utah Jazz (UTA)" },
    ];
    expect(lastFiling("UTA", "2026-12-02", rows)).toMatchObject({ iso: "2026-11-30", days: 2 });
    expect(lastFiling("UTA", "2026-12-05", rows)).toMatchObject({ iso: "2026-12-05", days: 0 });
    expect(lastFiling("BOS", "2026-12-05", rows)).toBeNull();
  });

  it("the Clippers' monitoring program runs five years from the ruling and then stops", () => {
    const ruling = LEAGUE_RULINGS.find((r) => r.penalties.some((p) => p.kind === "monitoring" && p.team === "LAC"))!;
    const plusYears = (n: number, days = 0) => {
      const d = new Date(`${ruling.date}T00:00:00Z`);
      d.setUTCFullYear(d.getUTCFullYear() + n);
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    };
    expect(monitoringOn("LAC", plusYears(0, -1))).toBeNull();
    expect(monitoringOn("LAC", ruling.date)).toMatchObject({ year: 1, of: 5, since: ruling.date });
    expect(monitoringOn("LAC", plusYears(1, 30))).toMatchObject({ year: 2 });
    expect(monitoringOn("LAC", plusYears(4, 30))).toMatchObject({ year: 5 });
    expect(monitoringOn("LAC", plusYears(5, 30))).toBeNull();
    expect(monitoringOn("BOS", ruling.date)).toBeNull();
  });
});
