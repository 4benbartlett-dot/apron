import { describe, it, expect } from "vitest";
import { DATA_AS_OF, PLAYER_INJURIES_2026 } from "@apron/data";
import { daysLeft, gamesMore, gamesOnSchedule, injuryType, isOut, recoveryMonths, saidOn, statedDays } from "../../../packages/data/scripts/injury-timeline.mjs";
import CAL from "../../../packages/data/src/injury-calibration.json";
import ABSENCES from "../../../packages/data/src/injury-absences.json";
import { absences, isMajor, nameKey, parseInjuryReport } from "../../../packages/data/scripts/parse-injury-report.mjs";
import RETURNS from "../../../packages/data/src/injury-returns.json";

// ---------------------------------------------------------------------------
// HOW LONG AN INJURY REPORT SAYS HE IS OUT.
//
// "The Raptors said on Thursday (Dec. 17) that Leonard will miss at least 2
// more months." The reader wanted the number next to the unit, and "more" is
// between them, so it found no timeline, gave him the week a report without
// one gets, and by Dec 23 had him healthy: Toronto was projected with him.
// Every sentence here is one Basketball-Reference printed.
// ---------------------------------------------------------------------------

const on = (date: string, text: string) => statedDays(text, new Date(date));

describe("reading a timeline from an injury report", () => {
  it("\"more\" does not hide the number in front of it", () => {
    expect(on("Dec 17, 2026", "Out (Knee) - The Raptors said on Thursday (Dec. 17) that Leonard will miss at least 2 more months, per Shams Charania of ESPN.")).toBeCloseTo(60.8);
    expect(on("Dec 10, 2026", "Out (Knee) - The Pistons said on Thursday (Dec. 10) that Cunningham will miss at least 2 more weeks.")).toBe(14);
    expect(on("Nov 20, 2026", "Out (Knee) - Leonard has progressed in his strength and conditioning program but will miss at least one more week, Michael Scotto of HoopsHype.com reports.")).toBe(7);
  });

  it("a range takes its upper end, with or without \"more\"", () => {
    expect(on("Dec 15, 2026", "Out (Calf) - The Hawks said on Tuesday (Dec. 15) that McCollum will miss at least 10-14 more days.")).toBe(14);
    expect(on("Oct 29, 2026", "Out (Knee) - The Raptors said on Thursday (Oct. 29) that Leonard is expected to miss at least 3-4 weeks.")).toBe(28);
  });

  it("a report with no timeline has none", () => {
    expect(on("Dec 17, 2026", "Out (Hamstring) - Knueppel remains without a timetable for a return, Owen O'Connor of SI.com.")).toBeNull();
    expect(on("Dec 11, 2026", "Out (Knee) - Beal has yet to make his season debut and no timeline has been given for his return.")).toBeNull();
  });

  it("the part of the month counts", () => {
    // Read as the 15th, the first day it could mean, whatever word came before.
    expect(on("Dec 24, 2026", "Out (Knee) - The Timberwolves said on Thursday (Dec. 24) that Edwards is targeting mid-to-late January for a return.")).toBe(27);
    // A month alone is its middle, and two months are the middle of both.
    expect(on("Oct 16, 2026", "Out (Knee) - The Warriors reported on Friday (Oct. 16) that Moody is progressing toward a potential return between December and January after rupturing his left patellar tendon in March.")).toBeCloseTo(75.5, 0);
  });

  it("a season is a season", () => {
    expect(on("Dec 22, 2026", "Out For Season (Shoulder) - The Magic said on Sunday (Dec. 20) that Bitadze was diagnosed with a ruptured left pectoral tendon and will miss the remainder of the 2026-27 campaign.")).toBe(Infinity);
  });
});

describe("whose words count, and from when", () => {
  const SHARPE = "Out (Knee) - The Trail Blazers announced on Monday (Aug. 24) that Sharpe expected to miss 6 months with a torn meniscus.";

  it("a timeline runs from the day it was said, not the day the row was updated", () => {
    // The row was updated on Dec 11, so his six months began again there and
    // he was out for the year.
    expect(saidOn(SHARPE, new Date("Dec 11, 2026")).toDateString()).toBe("Mon Aug 24 2026");
    const { days, basis } = daysLeft({ desc: SHARPE, updated: new Date("Dec 11, 2026"), today: new Date("Dec 23, 2026"), cal: CAL });
    expect(basis).toBe("stated timeline");
    expect(days).toBeGreaterThan(55);
    expect(days).toBeLessThan(65);
  });

  it("a sentence that prints no day is as old as its row", () => {
    const row = new Date("Dec 11, 2026");
    expect(saidOn("Out (Knee) - Beal has yet to make his season debut and no timeline has been given for his return.", row)).toBe(row);
  });

  it("an Achilles is a tear only when the report says so", () => {
    // Two weeks of tendinitis, read as twelve months.
    const wiggins = "Out (Achilles) - Wiggins is OUT for Wednesday's (Dec. 23) game against Detroit.";
    expect(recoveryMonths(wiggins)).toBe(0);
    expect(injuryType(wiggins)).toBe("Achilles");
    const hukporti = "Out For Season (Achilles) - The 76ers reported on Tuesday (Oct. 6) that Hukporti suffered a ruptured Achilles and is out for the 2026-27 season.";
    expect(recoveryMonths(hukporti)).toBe(12);
    expect(injuryType(hukporti)).toBe("Torn Achilles");
  });

  it("a labrum repair is months, though the report names no number", () => {
    const desc = "Out (Shoulder) - The Suns said on Friday (Sept. 11) that Williams underwent surgery to repair a torn labrum in his left shoulder and will miss an extended period of time, per Shams Charania of ESPN.";
    const { days } = daysLeft({ desc, updated: new Date("Sep 11, 2026"), today: new Date("Dec 23, 2026"), cal: CAL });
    expect(days).toBeGreaterThan(40);
  });

  it("a filed return beats the report, until the report prints a newer timeline", () => {
    const today = new Date("Dec 23, 2026");
    const filed = { back: new Date("Jan 3, 2027"), filed: new Date("Dec 20, 2026") };
    const old = "Out (Achilles) - The Timberwolves said on Tuesday (Nov. 24) that DiVincenzo has been cleared for team basketball activities, per Jon Krawczynski of The Athletic.";
    expect(daysLeft({ desc: old, updated: new Date("Nov 24, 2026"), today, cal: CAL, filed })).toMatchObject({ days: 11, basis: "reported" });
    const newer = "Out (Knee) - The Raptors reported Barnes to miss at least 1 more week due to knee injury.";
    expect(daysLeft({ desc: newer, updated: new Date("Dec 22, 2026"), today, cal: CAL, filed }).basis).toBe("stated timeline");
  });

  it("a filed return that goes by with him still out is not a clean bill of health", () => {
    const filed = { back: new Date("Dec 20, 2026"), filed: new Date("Dec 14, 2026") };
    const desc = "Out (Hamstring) - Knueppel remains without a timetable for a return, Owen O'Connor of SI.com.";
    expect(daysLeft({ desc, updated: new Date("Dec 17, 2026"), today: new Date("Dec 23, 2026"), cal: CAL, filed })).toEqual({ days: CAL.statedFloor, basis: "date passed" });
  });
});

// Eighteen players listed out on Dec 23, 2026 were projected to play that
// night, because the week or the date they had been given had run out. Anthony
// Edwards, Cade Cunningham and Damian Lillard were three of them.
describe("the injuries on file", () => {
  const rows = Object.entries(PLAYER_INJURIES_2026);

  it("nobody listed out is projected as available", () => {
    for (const [, r] of rows) if (isOut(r.desc)) {
      expect(r.gamesOut, r.name).toBeGreaterThan(0);
      expect(r.status, r.name).not.toBe("available");
    }
  });

  it("out for the season is every game left", () => {
    for (const [, r] of rows) if (/^Out For Season/.test(r.desc)) expect(r.gamesOut, r.name).toBe(r.gamesLeft);
  });

  it("every other absence comes with the day it ends", () => {
    for (const [, r] of rows) if (r.gamesOut > 0 && !/season|indefinitely/.test(r.status)) expect(r.back! >= DATA_AS_OF, `${r.name} ${r.back}`).toBe(true);
  });

  it("a filed return names its source, its day and its reason", () => {
    for (const [id, r] of Object.entries(RETURNS.byId)) {
      expect(r.source.length, id).toBeGreaterThan(5);
      expect(r.why.length, id).toBeGreaterThan(20);
      expect(r.filed, id).toMatch(/^202\d-\d\d-\d\d$/);
      expect(r.back, id).toMatch(/^(202\d-\d\d-\d\d|season|none|operation)$/);
      const row = PLAYER_INJURIES_2026[id];
      if (row) expect(row.name, id).toBe(r.name);
    }
  });

  it("what is assumed when nobody says was measured, and beats what it replaced", () => {
    // Scored on players it was not fitted on.
    expect(CAL.heldOut.after).toBeLessThan(CAL.heldOut.before);
    expect(CAL.heldOut.saidHealthyAfter).toBe(0);
    // The longer he has been out with no word, the longer he has left.
    for (let k = 1; k < CAL.noTimeline.length; k++) expect(CAL.noTimeline[k]!.more).toBeGreaterThanOrEqual(CAL.noTimeline[k - 1]!.more);
  });
});

// ---------------------------------------------------------------------------
// THE NBA'S OWN INJURY REPORT.
//
// It names everyone out of each game and with what, so it says how many games
// a player has missed, and it had seven players on Dec 30, 2026 that the
// Basketball-Reference list left out, LeBron James and Joel Embiid among them.
// ---------------------------------------------------------------------------
describe("the league's report", () => {
  // Words where the PDF puts them: a reason on two lines sits above and below
  // its row, and a team is printed once.
  const X = { date: 24, time: 80, match: 140, team: 205, player: 330, status: 470, reason: 560 };
  const page = (...cells: [keyof typeof X, number, string][]) =>
    `<page width="842" height="595">${cells
      .flatMap(([c, y, t]) => t.split(" ").map((w, i) => `<word xMin="${X[c] + i * 0.5}" yMin="${y - 4}" xMax="${X[c] + 40}" yMax="${y + 4}">${w}</word>`))
      .join("")}</page>`;
  const HEAD: [keyof typeof X, number, string][] = [["date", 60, "Game Date"], ["match", 60, "Matchup"], ["team", 60, "Team"], ["player", 60, "Player Name"], ["status", 60, "Current Status"], ["reason", 60, "Reason"]];

  const report = parseInjuryReport(
    page(
      ["team", 30, "Injury Report: 12/29/26 05:30 PM"],
      ...HEAD,
      ["date", 90, "12/29/2026"], ["match", 90, "SAC@PHI"], ["team", 90, "Sacramento Kings"], ["player", 90, "Murray, Keegan"], ["status", 90, "Out"],
      ["reason", 85, "Injury/Illness - Left Ankle"], ["reason", 95, "Injury Management"],
      ["player", 115, "Simmons, Ben"], ["status", 115, "Out"], ["reason", 115, "Injury/Illness - Left Achilles Repair"],
      ["team", 140, "Philadelphia 76ers"], ["reason", 140, "NOT YET SUBMITTED"],
    ),
  );

  it("reads a reason on two lines, and a team printed once", () => {
    expect(report.rows).toEqual([
      { date: "2026-12-29", team: "SAC", name: "Murray, Keegan", status: "Out", reason: "Injury/Illness - Left Ankle Injury Management" },
      { date: "2026-12-29", team: "SAC", name: "Simmons, Ben", status: "Out", reason: "Injury/Illness - Left Achilles Repair" },
    ]);
    expect(report.games).toEqual([{ date: "2026-12-29", away: "SAC", home: "PHI" }]);
  });

  it("a team that has not filed is not a healthy one", () => {
    expect(report.unfiled).toEqual([{ date: "2026-12-29", team: "PHI" }]);
  });

  it("refuses a page it can't read", () => {
    expect(() => parseInjuryReport(page(["team", 30, "Injury Report"], ...HEAD))).toThrow(/did not read/);
  });

  it("one name for a player, however it is printed", () => {
    expect(nameKey("Porziņģis, Kristaps")).toBe(nameKey("Kristaps Porzingis"));
    expect(nameKey("Lively II, Dereck")).toBe(nameKey("Dereck Lively II"));
  });

  it("managing a knee is not an operation on it", () => {
    expect(isMajor("Injury/Illness - Left Knee Injury Management")).toBe(false);
    expect(isMajor("Injury/Illness - Left Meniscus Surgery")).toBe(true);
    // The end of the row above, carried over a page break.
    expect(isMajor("Repair Injury/Illness - Left Ankle Sprain")).toBe(false);
  });

  it("an absence is every game in a row he was out hurt", () => {
    const day = (d: string, ...rows: [string, string, string][]) => ({
      day: d, games: [{ date: d, away: "SAC", home: "PHI" }],
      rows: rows.map(([name, status, reason]) => ({ date: d, team: "SAC", name, status, reason })),
    });
    const other: [string, string, string] = ["Simmons, Ben", "Out", "Injury/Illness - Left Achilles Repair"];
    const hurt: [string, string, string] = ["Murray, Keegan", "Out", "Injury/Illness - Left Ankle Sprain"];
    const { keeganmurray } = absences([
      day("2026-12-01", other, hurt),
      day("2026-12-03", other), // left off for a day, between two games missed with the same ankle
      day("2026-12-05", other, hurt),
      day("2026-12-07", other, ["Murray, Keegan", "Available", "Injury/Illness - Left Ankle Sprain"]),
      day("2026-12-09"), // nobody filed: not known, so not counted
      day("2026-12-11", other, ["Murray, Keegan", "Out", "Rest"]),
    ]);
    expect(keeganmurray!.games.map((g) => g.out)).toEqual([true, true, true, false, false]);
  });

  it("with no date, games missed so far say how many more", () => {
    const desc = "Out (Knee) - Beal has yet to make his season debut and no timeline has been given for his return.";
    const x = { desc, updated: new Date("Dec 11, 2026"), today: new Date("2026-12-30T00:00:00"), cal: CAL, absences: ABSENCES };
    expect(daysLeft({ ...x, official: { missed: 32, major: false } })).toMatchObject({ games: gamesMore(ABSENCES, { missed: 32, major: false }), basis: "games missed so far" });
    // One night off is a night off.
    expect(daysLeft({ ...x, official: { missed: 1, major: false } }).games).toBe(1);
    // A tear or an operation keeps its months.
    expect(daysLeft({ ...x, official: { missed: 32, major: true } }).basis).toBe("no timeline");
  });

  it("an operation with no date is what one cost everyone last season", () => {
    const desc = "Day To Day (Hamstring) - Lopez did not play on Tuesday's (Dec. 29) game against the Magic.";
    const filed = { back: Infinity, filed: new Date("2026-12-29T00:00:00"), operation: true };
    const est = daysLeft({ desc, updated: new Date("Dec 30, 2026"), today: new Date("2026-12-30T00:00:00"), cal: CAL, absences: ABSENCES, official: { missed: 10, major: false }, filed });
    expect(est).toMatchObject({ games: gamesMore(ABSENCES, { missed: 10, major: true }), basis: "reported" });
  });

  it("games are counted on his own team's schedule", () => {
    const today = new Date("2026-12-30T00:00:00");
    const left = ["2026-12-30", "2027-01-02", "2027-01-03", "2027-01-20"];
    expect(gamesOnSchedule({ days: 4 }, left, today, true)).toEqual({ games: 2, back: "2027-01-03" });
    expect(gamesOnSchedule({ days: 0 }, left, today, true)).toEqual({ games: 1, back: "2027-01-02" });
    expect(gamesOnSchedule({ days: 0 }, left, today, false)).toEqual({ games: 0 });
    expect(gamesOnSchedule({ days: Infinity }, left, today, true)).toEqual({ games: 4 });
  });

  it("was fitted on last season and beats the old rules on this one", () => {
    expect(ABSENCES.fittedOn.through < "2026-10-20").toBe(true);
    expect(ABSENCES.heldOut.after).toBeLessThan(ABSENCES.heldOut.before);
    expect(ABSENCES.heldOut.noDate.after).toBeLessThan(ABSENCES.heldOut.noDate.before);
  });

  it("every row counts its own team's games, and names the team in full", () => {
    for (const r of Object.values(PLAYER_INJURIES_2026)) {
      expect(r.gamesLeft, r.name).toBeGreaterThan(0);
      expect(r.gamesOut, r.name).toBeLessThanOrEqual(r.gamesLeft!);
      expect(r.team, r.name).toMatch(/ /);
    }
  });
});
