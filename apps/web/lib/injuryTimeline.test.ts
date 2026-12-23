import { describe, it, expect } from "vitest";
import { statedDays } from "../../../packages/data/scripts/injury-timeline.mjs";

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

  it("a season is a season", () => {
    expect(on("Dec 22, 2026", "Out For Season (Shoulder) - The Magic said on Sunday (Dec. 20) that Bitadze was diagnosed with a ruptured left pectoral tendon and will miss the remainder of the 2026-27 campaign.")).toBe(Infinity);
  });
});
