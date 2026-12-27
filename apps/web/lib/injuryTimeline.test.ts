import { describe, it, expect } from "vitest";
import { DATA_AS_OF, PLAYER_INJURIES_2026, PLAYER_INJURIES_GAMES_LEFT } from "@apron/data";
import { daysLeft, injuryType, isOut, recoveryMonths, saidOn, statedDays } from "../../../packages/data/scripts/injury-timeline.mjs";
import CAL from "../../../packages/data/src/injury-calibration.json";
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
    for (const [, r] of rows) if (/^Out For Season/.test(r.desc)) expect(r.gamesOut, r.name).toBe(PLAYER_INJURIES_GAMES_LEFT);
  });

  it("every other absence comes with the day it ends", () => {
    for (const [, r] of rows) if (r.gamesOut > 0 && !/season|indefinitely/.test(r.status)) expect(r.back! >= DATA_AS_OF, `${r.name} ${r.back}`).toBe(true);
  });

  it("a filed return names its source, its day and its reason", () => {
    for (const [id, r] of Object.entries(RETURNS.byId)) {
      expect(r.source.length, id).toBeGreaterThan(5);
      expect(r.why.length, id).toBeGreaterThan(20);
      expect(r.filed, id).toMatch(/^202\d-\d\d-\d\d$/);
      expect(r.back, id).toMatch(/^(202\d-\d\d-\d\d|season|none)$/);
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
