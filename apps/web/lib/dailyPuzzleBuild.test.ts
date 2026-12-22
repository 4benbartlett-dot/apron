import { describe, it, expect } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_AS_OF, type DailyDay, type DailyPuzzle } from "@apron/data";
import { addDays, buildDay, reruled, DAILY_LAUNCH, PUZZLE_LINES } from "@/lib/dailyPuzzle";
import { TRADES_PER_DAY, leagueDay } from "@/lib/dailyShared";
import { DAILY_ON } from "@/lib/dailyOn";

// ---------------------------------------------------------------------------
// BUILD the Daily.
//
// daily-puzzles.json holds each day's five trades so that everyone who opens
// the page on a given day gets the same five. A trade is made from the
// rosters as they stand, and rosters move: a player in next Tuesday's can be
// traded on Monday. So each refresh keeps the days already played as they
// were, re-rules every trade from today on, keeps the ones that still get
// the ruling they were stored with, and makes new ones in place of the rest.
//
//   BUILD_DAILY_PUZZLES=1 npx vitest run lib/dailyPuzzleBuild.test.ts
//
// Without the variable this only reports what a build would change, so a
// normal test run never rewrites committed data.
// ---------------------------------------------------------------------------

const FILE = join(__dirname, "..", "..", "..", "packages", "data", "src", "daily-puzzles.json");
/** Days ahead to keep made. A refresh every week or two never runs out. */
const AHEAD = 30;

/** The file as it is, as days. On its first day the Daily was one trade a
 * day, stored under `puzzles`; each of those reads as the first trade of its
 * day, without its hints, and the day is filled out to five around it. */
function stored(): DailyDay[] {
  const file = JSON.parse(readFileSync(FILE, "utf8")) as { days?: DailyDay[]; puzzles?: (DailyPuzzle & { hints?: unknown })[] };
  if (file.days) return file.days;
  return (file.puzzles ?? []).map(({ hints: _hints, ...p }) => ({ date: p.date, n: p.n, puzzles: [p] }));
}

// Off the site, no days are made: a refresh calls this and nothing happens.
describe.skipIf(!DAILY_ON)("the Daily: build", () => {
  it("keeps what has been played, and makes or remakes every day from today on", () => {
    const had = stored();
    // What has been played is decided by the clock, not by the data's date:
    // a day that has come is not remade because the rosters are a day old.
    const now = leagueDay();
    const today = [DAILY_LAUNCH, DATA_AS_OF, now].sort().at(-1)!;
    // A day of fewer than five is from before the change to five and is filled out.
    const out = had.filter((d) => d.date < today && d.puzzles.length >= TRADES_PER_DAY);
    let kept = 0;
    let made = 0;
    const from = had.find((d) => d.puzzles.length < TRADES_PER_DAY && d.date < today)?.date ?? today;
    const span = Math.round((Date.parse(today) - Date.parse(from)) / 864e5) + AHEAD;
    for (let i = 0; i < span; i++) {
      const date = addDays(from, i);
      const played = out.find((d) => d.date === date);
      if (played) continue;
      // A trade that still gets its answer stays, with today's figures.
      const standing = (had.find((d) => d.date === date)?.puzzles ?? []).flatMap((p) => reruled(p) ?? []);
      const day = buildDay(date, out, standing);
      expect(day, `five trades could not be made for ${date}`).not.toBeNull();
      expect(day!.puzzles, date).toHaveLength(TRADES_PER_DAY);
      kept += standing.length;
      made += TRADES_PER_DAY - standing.length;
      out.push(day!);
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    console.log(`  the Daily: ${had.filter((d) => d.date < today && d.puzzles.length >= TRADES_PER_DAY).length} day(s) played and kept; ${kept} trades still stand and ${made} were made`);
    if (process.env.BUILD_DAILY_PUZZLES === "1") {
      writeFileSync(
        FILE,
        JSON.stringify(
          {
            note:
              "The Daily (/daily): five trades a day, each a real trade between two rosters with the one rule that blocks it, or none. Made by apps/web/lib/dailyPuzzle.ts from the rosters as they stood on `generatedOn` and ruled by the board's own ruleOnBaseTrade. Days before `generatedOn` are kept as they were played. Trades from it on are re-ruled at every refresh and replaced if the ruling changed. Do not edit by hand.",
            launch: DAILY_LAUNCH,
            generatedOn: today,
            lines: PUZZLE_LINES,
            days: out,
          },
          null,
          2,
        ) + "\n",
      );
    }
  });
});
