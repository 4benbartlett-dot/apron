import { describe, it, expect } from "vitest";
import { nextLeagueYear, spendingPower } from "@apron/cba-engine";
import { BI_ANNUAL_USES, biAnnualBarFor } from "@apron/data";
import check from "../../../packages/data/src/external-roster-check.json";
import { BI_ANNUAL_BARRED, C, TEAM_IDS, YEAR, exceptionClock, feedStateOf } from "@/lib/league";

// Art. VII §6(d)(3): no team may use "all or any portion of the Bi-annual
// Exception … in any two (2) consecutive Salary Cap Years". Five teams used
// theirs in 2025-26. Until Dec 16, 2026 the data did not say which, and the
// signing drawer offered four of them one they do not have. (The fifth, the
// Lakers, used cap room in July and had none anyway.)
describe("who has a bi-annual exception this season", () => {
  it("not the five that used one in 2025-26", () => {
    expect(BI_ANNUAL_BARRED.map((u) => `${u.team} ${u.player}`)).toEqual(
      expect.arrayContaining(["CHA Malaki Branham", "DET Daniss Jenkins", "LAL Marcus Smart", "UTA Kevin Love", "WAS Blake Wesley"]),
    );
    expect(BI_ANNUAL_BARRED).toHaveLength(5);
    for (const u of BI_ANNUAL_BARRED) {
      const power = spendingPower(C.salaryCap + 10_000_000, C, { ...exceptionClock([], u.team) });
      expect(power.mechanisms.map((m) => m.id), u.team).not.toContain("bae");
    }
  });

  it("agrees with Spotrac: none of the five has a bi-annual row on its team page, and the rest can account for theirs", () => {
    const pages = check.byTeam as Record<string, { exceptions: { type: string }[] }>;
    for (const team of TEAM_IDS) {
      const types = pages[team]!.exceptions.map((e) => e.type);
      if (biAnnualBarFor(team, YEAR)) {
        expect(types, team).not.toContain("Bi-Annual");
        continue;
      }
      // No row and no use last season: it used cap room, or Spotrac lists it
      // with the taxpayer mid-level, which is a team at or over the first
      // apron. Cleveland is that team with a few thousand dollars under it.
      if (!types.includes("Bi-Annual")) {
        expect(feedStateOf(team).roomTeam || types.includes("Taxpayer Mid-Level"), `${team} has no bi-annual row`).toBe(true);
      }
    }
  });

  it("every use this season is on the list, so next season's bar follows from it", () => {
    const spent = TEAM_IDS.filter((t) => (feedStateOf(t).consumed.bae ?? 0) > 0).sort();
    expect(BI_ANNUAL_USES.filter((u) => u.leagueYear === YEAR).map((u) => u.team).sort()).toEqual(spent);
    for (const t of spent) expect(biAnnualBarFor(t, nextLeagueYear(YEAR))?.leagueYear, t).toBe(YEAR);
  });

  it("no team is listed in two straight seasons, and each use has a source", () => {
    for (const u of BI_ANNUAL_USES) {
      expect(biAnnualBarFor(u.team, u.leagueYear), u.team).toBeUndefined();
      expect(u.source.length).toBeGreaterThan(20);
    }
  });
});
