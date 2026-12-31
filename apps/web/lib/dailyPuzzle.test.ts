import { describe, it, expect } from "vitest";
import { DAILY_DAYS, DATA_AS_OF } from "@apron/data";
import { addDays, buildDay, dayStands, reruled, spellOut, stillStands, ALL_CHOICES } from "@/lib/dailyPuzzle";
import { DAILY_LAUNCH, EMPTY, LEGAL, TRADES_PER_DAY, answer, dayFor, isOver, leagueDay, optionLabel, puzzleNumber, readResult, scoreOf, shareText, tally, untilNext } from "@/lib/dailyShared";
import { DAILY_ON } from "@/lib/dailyOn";
import { TEAM_IDS } from "@/lib/league";
import { provision } from "@/lib/provisions";

// The Daily is five trades a day and one question about each: is it legal,
// and if not, which rule stops it? One answer per trade, so a day is five
// squares. The answers are the board's. A puzzle is a trade ruleOnBaseTrade
// blocks for exactly one reason, or for none, and these hold every stored
// trade that has not been played yet to that.
//
// It launched on Dec 8, 2026 as one trade a day with three guesses. Ben, the
// next day: "it should be like 5 of those per day. makes the sending w
// green/red emojis make more sense."

/** Tests that need days made from today's rosters. While the Daily is off the
 * site nobody makes them, and it must not hold up a refresh. */
const whileOn = it.skipIf(!DAILY_ON);

const today = DATA_AS_OF < DAILY_LAUNCH ? DAILY_LAUNCH : DATA_AS_OF;
const upcoming = DAILY_DAYS.filter((d) => d.date >= today);
const allPuzzles = DAILY_DAYS.flatMap((d) => d.puzzles);
const namesIn = (p: (typeof allPuzzles)[number]) => p.sides.flatMap((s) => s.sends.filter((a) => a.salary != null).map((a) => a.name));

describe("the stored days", () => {
  whileOn("cover the next two weeks, five trades a day, numbered from the launch", () => {
    for (let i = 0; i < 14; i++) {
      const date = addDays(today, i);
      const d = DAILY_DAYS.find((x) => x.date === date);
      expect(d, `no day stored for ${date}: run the build (see dailyPuzzleBuild.test.ts)`).toBeDefined();
      expect(d!.n).toBe(puzzleNumber(date));
    }
    for (const d of DAILY_DAYS) {
      expect(d.puzzles, d.date).toHaveLength(TRADES_PER_DAY);
      for (const p of d.puzzles) expect([p.date, p.n], d.date).toEqual([d.date, d.n]);
    }
    const dates = DAILY_DAYS.map((d) => d.date);
    expect(dates).toEqual([...new Set(dates)].sort());
    expect(puzzleNumber(DAILY_LAUNCH)).toBe(1);
  });

  whileOn("every trade not yet played still gets the ruling it was stored with", () => {
    // A player traded since the trade was made, a freeze that lifted, a team
    // that crossed a line: the build replaces it. This fails until it is run.
    const stale = upcoming.filter((d) => !dayStands(d)).map((d) => `${d.date} (No. ${d.n})`);
    expect(stale, "re-run: BUILD_DAILY_PUZZLES=1 npx vitest run lib/dailyPuzzleBuild.test.ts").toEqual([]);
  });

  it("a day is five different trades: no player twice, and the answers differ", () => {
    for (const d of DAILY_DAYS) {
      const names = d.puzzles.flatMap(namesIn);
      expect(new Set(names).size, d.date).toBe(names.length);
      expect(new Set(d.puzzles.map((p) => p.token)).size, d.date).toBe(TRADES_PER_DAY);
      // "Legal" may come up twice in a day. Nothing else repeats.
      const counts = new Map<string, number>();
      for (const p of d.puzzles) counts.set(p.answer, (counts.get(p.answer) ?? 0) + 1);
      // Three on Dec 11: one of them was stored as blocked, and was legal with
      // a trade exception. Corrected Dec 30, 2026 with four others.
      const legalMax = d.date === "2026-12-11" ? 3 : 2;
      for (const [a, n] of counts) expect(n, `${d.date} ${a}`).toBeLessThanOrEqual(a === LEGAL ? legalMax : 1);
      // Easiest first.
      expect(d.puzzles.map((p) => p.level), d.date).toEqual([...d.puzzles.map((p) => p.level)].sort());
    }
  });

  it("each trade has six different choices, the right one among them, and \"legal\" last", () => {
    for (const p of allPuzzles) {
      expect(p.options, p.token).toHaveLength(6);
      expect(new Set(p.options).size, p.date).toBe(6);
      expect(p.options, p.date).toContain(p.answer);
      expect(p.options.at(-1), p.date).toBe(LEGAL);
      for (const o of p.options) {
        expect(ALL_CHOICES, `${p.date} ${o}`).toContain(o);
        if (o !== LEGAL) expect(provision(o), `${p.date} ${o}`).toBeDefined();
      }
    }
  });

  it("the right answer is not always in the same place", () => {
    // One answer per trade: if the answer sat first every time, a day would be a pattern.
    const spots = new Set(allPuzzles.filter((p) => p.answer !== LEGAL).map((p) => p.options.indexOf(p.answer)));
    expect(spots.size).toBeGreaterThanOrEqual(4);
  });

  it("a blocked trade carries the board's reason and a citation; a legal one carries neither", () => {
    for (const p of allPuzzles) {
      if (p.answer === LEGAL) {
        expect(p.reason, p.date).toBe("");
        continue;
      }
      expect(p.reason.length, p.date).toBeGreaterThan(30);
      expect(p.citation, p.date).toMatch(/Art\.|league rule/i);
    }
  });

  it("each side sends something, and every player has a salary", () => {
    for (const p of allPuzzles) {
      expect(p.sides[0].team).not.toBe(p.sides[1].team);
      for (const s of p.sides) {
        expect(s.sends.length, `${p.date} ${s.team}`).toBeGreaterThan(0);
        expect(s.payroll, `${p.date} ${s.team}`).toBeGreaterThan(100_000_000);
        for (const a of s.sends) if (!/pick$/.test(a.name)) expect(a.salary, `${p.date} ${a.name}`).toBeGreaterThan(0);
      }
    }
  });

  it("every wrong choice says why it is wrong, in a sentence of its own", () => {
    for (const p of allPuzzles) {
      const wrong = p.options.filter((o) => o !== p.answer);
      expect(Object.keys(p.whyNot).sort(), p.date).toEqual([...wrong].sort());
      for (const o of wrong) {
        expect(p.whyNot[o]!.length, `${p.date} ${o}`).toBeGreaterThan(20);
        expect(p.whyNot[o], `${p.date} ${o}`).toMatch(/[.!]$/);
        if (p.reason) expect(p.whyNot[o], `${p.date} ${o}`).not.toBe(p.reason);
      }
      // Saying "legal" when it is not gets a plain no, never the rule.
      if (p.answer !== LEGAL) expect(p.whyNot[LEGAL], p.date).not.toMatch(/apron|cap|freeze|wait/i);
    }
  });

  it("a team is written by name, never by its code", () => {
    const code = new RegExp(`\\b(${TEAM_IDS.join("|")})\\b`);
    for (const p of allPuzzles) {
      for (const text of [p.reason, ...Object.values(p.whyNot)]) expect(text, `${p.date}: ${text}`).not.toMatch(code);
    }
    expect(spellOut("DEN would finish over the second apron.")).toBe("Denver would finish over the second apron.");
    // Los Angeles is two teams: those go by nickname, with the verb to match.
    expect(spellOut("LAL sends $5.30M and takes back $5.32M.")).toBe("The Lakers send $5.30M and take back $5.32M.");
    expect(spellOut("LAC takes back more than it sends, which hard-caps it at the first apron.")).toBe(
      "The Clippers take back more than they send, which hard-caps them at the first apron.",
    );
  });

  it("the payroll after the trade is the payroll before, less what leaves, plus what arrives", () => {
    for (const p of allPuzzles) {
      const [a, b] = p.sides;
      const out = (s: typeof a) => s.sends.reduce((t, x) => t + (x.salary ?? 0), 0);
      // Within a few million: a trade exception or an unlikely bonus can move a side's figure.
      expect(Math.abs(a.after - (a.payroll - out(a) + out(b))), `${p.date} ${a.team}`).toBeLessThan(6_000_000);
      expect(Math.abs(b.after - (b.payroll - out(b) + out(a))), `${p.date} ${b.team}`).toBeLessThan(6_000_000);
      for (const s of p.sides) expect([...s.exceptions].sort((x, y) => y - x), `${p.date} ${s.team}`).toEqual(s.exceptions);
      expect([1, 2, 3], p.date).toContain(p.level);
    }
  });

  whileOn("a month has variety, and \"legal\" is a real possibility without being the usual answer", () => {
    const answers = upcoming.flatMap((d) => d.puzzles.map((p) => p.answer));
    expect(new Set(answers).size).toBeGreaterThanOrEqual(7);
    const legal = answers.filter((a) => a === LEGAL).length / answers.length;
    expect(legal).toBeGreaterThan(0.1);
    expect(legal).toBeLessThan(0.35);
  });
});

describe("making a day", () => {
  it("a date makes the same five every time from the same rosters", () => {
    const a = buildDay(addDays(today, 3), []);
    const b = buildDay(addDays(today, 3), []);
    expect(a).not.toBeNull();
    expect(a).toEqual(b);
    expect(dayStands(a!)).toBe(true);
  });

  whileOn("keeps the trades a day already has and makes the rest around them", () => {
    const d = upcoming[2]!;
    const kept = d.puzzles.slice(0, 2);
    const made = buildDay(d.date, [], kept)!;
    expect(made.puzzles).toHaveLength(TRADES_PER_DAY);
    for (const p of kept) expect(made.puzzles.map((x) => x.token)).toContain(p.token);
  });

  whileOn("a stored trade whose answer was tampered with does not stand, and cannot be ruled back in", () => {
    const p = upcoming.flatMap((d) => d.puzzles).find((x) => x.answer !== LEGAL)!;
    expect(stillStands({ ...p, answer: LEGAL })).toBe(false);
    expect(reruled({ ...p, answer: LEGAL })).toBeNull();
    expect(stillStands({ ...p, reason: "something else" })).toBe(false);
    // The trade itself is fine: ruled again, it comes back as it was stored.
    expect(reruled({ ...p, reason: "something else" })).toEqual(p);
  });
});

describe("playing it", () => {
  const day = DAILY_DAYS[0]!;
  const rightFor = (i: number) => day.puzzles[i]!.answer;
  const wrongFor = (i: number) => day.puzzles[i]!.options.find((o) => o !== day.puzzles[i]!.answer)!;
  /** Answer the day's trades in order: true for right, false for wrong. */
  const play = (marks: boolean[]) => marks.reduce((r, m, i) => answer(day, r, m ? rightFor(i) : wrongFor(i)), EMPTY);

  it("the day turns over at midnight in New York", () => {
    expect(leagueDay(new Date("2026-12-09T04:59:00Z"))).toBe("2026-12-08");
    expect(leagueDay(new Date("2026-12-09T05:00:00Z"))).toBe("2026-12-09");
  });

  it("shows the day asked for, or the newest one when that day has not been made", () => {
    expect(dayFor(DAILY_DAYS, day.date)).toBe(day);
    expect(dayFor(DAILY_DAYS, "2099-01-01")).toBe(DAILY_DAYS.at(-1));
  });

  it("takes one answer per trade, in order, and is over after five", () => {
    let r = EMPTY;
    for (let i = 0; i < TRADES_PER_DAY; i++) {
      expect(isOver(day, r)).toBe(false);
      r = answer(day, r, i % 2 ? wrongFor(i) : rightFor(i));
    }
    expect(isOver(day, r)).toBe(true);
    expect(r.marks).toEqual([true, false, true, false, true]);
    expect(scoreOf(r)).toBe(3);
    // A sixth answer changes nothing.
    expect(answer(day, r, LEGAL)).toBe(r);
  });

  it("shares a square per trade and the score, never an answer", () => {
    const r = play([true, true, false, true, false]);
    const text = shareText(day, r);
    expect(text).toBe(`Over the Apron Daily No. ${day.n}  3/5\n🟩🟩🟥🟩🟥\nhttps://overtheapron.com/daily?d=${day.date}`);
    for (const p of day.puzzles) if (p.answer !== LEGAL) expect(text).not.toContain(optionLabel(p.answer));
  });

  it("reads back what it saved, and treats the first day's one-trade result as not played", () => {
    const r = play([true, false, true, true, true]);
    expect(readResult(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(readResult({ guesses: ["salary-matching", "hard-cap"], solved: true })).toBeNull();
    expect(readResult({ picks: ["a"], marks: [] })).toBeNull();
    expect(readResult("nonsense")).toBeNull();
  });

  it("counts down to midnight in New York", () => {
    expect(untilNext(new Date("2026-12-09T04:00:00Z"))).toBe("1h 00m");
    expect(untilNext(new Date("2026-12-08T19:46:00Z"))).toBe("9h 14m");
    expect(untilNext(new Date("2026-12-09T05:00:00Z"))).toBe("24h 00m");
  });

  it("tallies days finished, trades right, the run of days and the clean sheets", () => {
    const clean = play([true, true, true, true, true]);
    const three = play([true, false, true, false, true]);
    const half = play([true, true]);
    expect(tally({ "2026-12-08": clean, "2026-12-09": three, "2026-12-10": clean }, "2026-12-10")).toEqual({ played: 3, right: 13, asked: 15, streak: 3, perfect: 2 });
    // A day left unfinished is not a day played, and breaks the run.
    expect(tally({ "2026-12-08": clean, "2026-12-09": half, "2026-12-10": three }, "2026-12-10")).toEqual({ played: 2, right: 8, asked: 10, streak: 1, perfect: 1 });
    // Yesterday's finish still counts as a live run until today is played.
    expect(tally({ "2026-12-08": clean, "2026-12-09": three }, "2026-12-10").streak).toBe(2);
    expect(tally({ "2026-12-07": clean, "2026-12-08": three }, "2026-12-10").streak).toBe(0);
  });
});
