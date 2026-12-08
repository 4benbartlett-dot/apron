import { describe, it, expect } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_AS_OF, type DailyPuzzle } from "@apron/data";
import { addDays, buildPuzzle, stillStands, DAILY_LAUNCH, PUZZLE_LINES } from "@/lib/dailyPuzzle";

// ---------------------------------------------------------------------------
// BUILD the daily puzzles.
//
// daily-puzzles.json holds one puzzle per day so that everyone who opens the
// page on a given day gets the same trade. A puzzle is made from the rosters
// as they stand, and rosters move: a player in next Tuesday's puzzle can be
// traded on Monday. So each refresh keeps the days already played as they
// were, re-rules every day from today on, and makes a new puzzle for any day
// whose trade no longer gets the ruling it was stored with.
//
//   BUILD_DAILY_PUZZLES=1 npx vitest run lib/dailyPuzzleBuild.test.ts
//
// Without the variable this only reports what a build would change, so a
// normal test run never rewrites committed data.
// ---------------------------------------------------------------------------

const FILE = join(__dirname, "..", "..", "..", "packages", "data", "src", "daily-puzzles.json");
/** Days ahead to keep made. A refresh every week or two never runs out. */
const AHEAD = 30;

describe("daily puzzles: build", () => {
  it("keeps what has been played, and makes or remakes every day from today on", () => {
    const file = JSON.parse(readFileSync(FILE, "utf8")) as { puzzles: DailyPuzzle[] };
    const today = DATA_AS_OF < DAILY_LAUNCH ? DAILY_LAUNCH : DATA_AS_OF;
    const kept = file.puzzles.filter((p) => p.date < today);
    const out = [...kept];
    let remade = 0;
    let made = 0;
    for (let i = 0; i < AHEAD; i++) {
      const date = addDays(today, i);
      const had = file.puzzles.find((p) => p.date === date);
      if (had && stillStands(had)) {
        out.push(had);
        continue;
      }
      const fresh = buildPuzzle(date, out);
      expect(fresh, `no puzzle could be made for ${date}`).not.toBeNull();
      out.push(fresh!);
      if (had) remade++;
      else made++;
    }
    console.log(`  daily puzzles: ${kept.length} played and kept, ${AHEAD - remade - made} still stand, ${remade} remade, ${made} new`);
    if (process.env.BUILD_DAILY_PUZZLES === "1") {
      writeFileSync(
        FILE,
        JSON.stringify(
          {
            note:
              "One puzzle a day for /daily: a real trade between two rosters, and the one rule that blocks it (or none). Made by apps/web/lib/dailyPuzzle.ts from the rosters as they stood on `generatedOn` and ruled by the board's own ruleOnBaseTrade. Days before `generatedOn` are kept as they were played. Days from it on are re-ruled at every refresh and remade if the ruling changed. Do not edit by hand.",
            launch: DAILY_LAUNCH,
            generatedOn: today,
            lines: PUZZLE_LINES,
            puzzles: out,
          },
          null,
          2,
        ) + "\n",
      );
    }
  });
});
