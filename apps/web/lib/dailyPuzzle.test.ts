import { describe, it, expect } from "vitest";
import { DAILY_PUZZLES, DATA_AS_OF } from "@apron/data";
import { addDays, buildPuzzle, spellOut, stillStands, ALL_CHOICES } from "@/lib/dailyPuzzle";
import { DAILY_LAUNCH, LEGAL, MAX_GUESSES, leagueDay, optionLabel, puzzleFor, puzzleNumber, shareText, streaks, untilNext } from "@/lib/dailyShared";
import { TEAM_IDS } from "@/lib/league";
import { provision } from "@/lib/provisions";

// The Daily is one trade a day and one question: is it legal, and if not,
// which rule stops it? The answer is the board's. A puzzle is a trade that
// ruleOnBaseTrade blocks for exactly one reason, or for none, and these hold
// every stored puzzle that has not been played yet to that.

const today = DATA_AS_OF < DAILY_LAUNCH ? DAILY_LAUNCH : DATA_AS_OF;
const upcoming = DAILY_PUZZLES.filter((p) => p.date >= today);

describe("the stored puzzles", () => {
  it("cover the next two weeks, one a day, numbered from the launch", () => {
    for (let i = 0; i < 14; i++) {
      const date = addDays(today, i);
      const p = DAILY_PUZZLES.find((x) => x.date === date);
      expect(p, `no puzzle stored for ${date}: run the build (see dailyPuzzleBuild.test.ts)`).toBeDefined();
      expect(p!.n).toBe(puzzleNumber(date));
    }
    const dates = DAILY_PUZZLES.map((p) => p.date);
    expect(dates).toEqual([...new Set(dates)].sort());
    expect(puzzleNumber(DAILY_LAUNCH)).toBe(1);
  });

  it("every puzzle not yet played still gets the ruling it was stored with", () => {
    // A player traded since the puzzle was made, a freeze that lifted, a team
    // that crossed a line: the build remakes the day. This fails until it is run.
    const stale = upcoming.filter((p) => !stillStands(p)).map((p) => `${p.date} (No. ${p.n})`);
    expect(stale, "re-run: BUILD_DAILY_PUZZLES=1 npx vitest run lib/dailyPuzzleBuild.test.ts").toEqual([]);
  });

  it("each has six different choices, the right one among them, and \"legal\" last", () => {
    for (const p of DAILY_PUZZLES) {
      expect(p.options, p.date).toHaveLength(6);
      expect(new Set(p.options).size, p.date).toBe(6);
      expect(p.options, p.date).toContain(p.answer);
      expect(p.options.at(-1), p.date).toBe(LEGAL);
      for (const o of p.options) {
        expect(ALL_CHOICES, `${p.date} ${o}`).toContain(o);
        if (o !== LEGAL) expect(provision(o), `${p.date} ${o}`).toBeDefined();
      }
    }
  });

  it("a blocked trade carries the board's reason and a citation; a legal one carries neither", () => {
    for (const p of DAILY_PUZZLES) {
      if (p.answer === LEGAL) {
        expect(p.reason, p.date).toBe("");
        continue;
      }
      expect(p.reason.length, p.date).toBeGreaterThan(30);
      expect(p.citation, p.date).toMatch(/Art\.|league rule/i);
    }
  });

  it("each side sends something, and every player has a salary", () => {
    for (const p of DAILY_PUZZLES) {
      expect(p.sides[0].team).not.toBe(p.sides[1].team);
      for (const s of p.sides) {
        expect(s.sends.length, `${p.date} ${s.team}`).toBeGreaterThan(0);
        expect(s.payroll, `${p.date} ${s.team}`).toBeGreaterThan(100_000_000);
        for (const a of s.sends) if (!/pick$/.test(a.name)) expect(a.salary, `${p.date} ${a.name}`).toBeGreaterThan(0);
      }
      expect(p.hints.length, p.date).toBeGreaterThan(0);
    }
  });

  it("every wrong choice says why it is wrong, in a sentence of its own", () => {
    for (const p of DAILY_PUZZLES) {
      const wrong = p.options.filter((o) => o !== p.answer);
      expect(Object.keys(p.whyNot).sort(), p.date).toEqual([...wrong].sort());
      for (const o of wrong) {
        expect(p.whyNot[o]!.length, `${p.date} ${o}`).toBeGreaterThan(20);
        expect(p.whyNot[o], `${p.date} ${o}`).toMatch(/[.!]$/);
        // An explanation must not be the answer's own reason.
        if (p.reason) expect(p.whyNot[o], `${p.date} ${o}`).not.toBe(p.reason);
      }
      // Guessing "legal" when it is not gets a plain no, never the rule.
      if (p.answer !== LEGAL) expect(p.whyNot[LEGAL], p.date).not.toMatch(/apron|cap|freeze|wait/i);
    }
  });

  it("a team is written by name, never by its code", () => {
    const code = new RegExp(`\\b(${TEAM_IDS.join("|")})\\b`);
    for (const p of DAILY_PUZZLES) {
      for (const text of [p.reason, ...p.hints, ...Object.values(p.whyNot)]) expect(text, `${p.date}: ${text}`).not.toMatch(code);
    }
    expect(spellOut("DEN would finish over the second apron.")).toBe("Denver would finish over the second apron.");
    // Los Angeles is two teams: those go by nickname, with the verb to match.
    expect(spellOut("LAL sends $5.30M and takes back $5.32M.")).toBe("The Lakers send $5.30M and take back $5.32M.");
    expect(spellOut("LAC takes back more than it sends, which hard-caps it at the first apron.")).toBe(
      "The Clippers take back more than they send, which hard-caps them at the first apron.",
    );
  });

  it("the payroll after the trade is the payroll before, less what leaves, plus what arrives", () => {
    for (const p of DAILY_PUZZLES) {
      const [a, b] = p.sides;
      const out = (s: typeof a) => s.sends.reduce((t, x) => t + (x.salary ?? 0), 0);
      // Within a few million: a trade exception or an unlikely bonus can move a side's figure.
      expect(Math.abs(a.after - (a.payroll - out(a) + out(b))), `${p.date} ${a.team}`).toBeLessThan(6_000_000);
      expect(Math.abs(b.after - (b.payroll - out(b) + out(a))), `${p.date} ${b.team}`).toBeLessThan(6_000_000);
      for (const s of p.sides) expect([...s.exceptions].sort((x, y) => y - x), `${p.date} ${s.team}`).toEqual(s.exceptions);
      expect([1, 2, 3], p.date).toContain(p.level);
    }
  });

  it("the same answer does not come up two days running, and a month has variety", () => {
    for (let i = 1; i < upcoming.length; i++) expect(`${upcoming[i]!.date} ${upcoming[i]!.answer}`).not.toBe(`${upcoming[i]!.date} ${upcoming[i - 1]!.answer}`);
    expect(new Set(upcoming.map((p) => p.answer)).size).toBeGreaterThanOrEqual(5);
    // "Legal" has to be a real possibility, or nobody guesses it and it teaches nothing.
    expect(upcoming.some((p) => p.answer === LEGAL)).toBe(true);
  });
});

describe("making a puzzle", () => {
  it("a date makes the same puzzle every time from the same rosters", () => {
    const a = buildPuzzle(addDays(today, 3), []);
    const b = buildPuzzle(addDays(today, 3), []);
    expect(a).not.toBeNull();
    expect(a).toEqual(b);
    expect(stillStands(a!)).toBe(true);
  });

  it("a stored puzzle whose answer was tampered with does not stand", () => {
    const p = upcoming.find((x) => x.answer !== LEGAL)!;
    expect(stillStands({ ...p, answer: LEGAL })).toBe(false);
    expect(stillStands({ ...p, reason: "something else" })).toBe(false);
  });
});

describe("playing it", () => {
  const p = DAILY_PUZZLES.find((x) => x.answer !== LEGAL)!;
  const wrong = p.options.find((o) => o !== p.answer)!;

  it("the day turns over at midnight in New York", () => {
    expect(leagueDay(new Date("2026-12-09T04:59:00Z"))).toBe("2026-12-08");
    expect(leagueDay(new Date("2026-12-09T05:00:00Z"))).toBe("2026-12-09");
  });

  it("shows the day's puzzle, or the newest one when the day's has not been made", () => {
    expect(puzzleFor(DAILY_PUZZLES, p.date)).toBe(p);
    expect(puzzleFor(DAILY_PUZZLES, "2099-01-01")).toBe(DAILY_PUZZLES.at(-1));
  });

  it("shares a square per guess and the score, never the answer", () => {
    const text = shareText(p, { guesses: [wrong, p.answer], solved: true });
    expect(text).toBe(`Over the Apron Daily No. ${p.n}  2/${MAX_GUESSES}\n🟥🟩\nhttps://overtheapron.com/daily?d=${p.date}`);
    expect(shareText(p, { guesses: [wrong, wrong, wrong], solved: false })).toContain(`X/${MAX_GUESSES}`);
    expect(text).not.toContain(optionLabel(p.answer));
  });

  it("counts down to midnight in New York", () => {
    expect(untilNext(new Date("2026-12-09T04:00:00Z"))).toBe("1h 00m");
    expect(untilNext(new Date("2026-12-08T19:46:00Z"))).toBe("9h 14m");
    expect(untilNext(new Date("2026-12-09T05:00:00Z"))).toBe("24h 00m");
  });

  it("counts a run of days won in a row, and ends it on a miss or a skipped day", () => {
    const win = { guesses: ["a"], solved: true };
    const loss = { guesses: ["a", "b", "c"], solved: false };
    expect(streaks({ "2026-12-08": win, "2026-12-09": win, "2026-12-10": win }, "2026-12-10")).toEqual({ played: 3, won: 3, current: 3, best: 3 });
    expect(streaks({ "2026-12-08": win, "2026-12-09": loss, "2026-12-10": win }, "2026-12-10")).toMatchObject({ played: 3, won: 2, current: 1, best: 1 });
    // Yesterday's win still counts as a live run until today is played.
    expect(streaks({ "2026-12-08": win, "2026-12-09": win }, "2026-12-10").current).toBe(2);
    expect(streaks({ "2026-12-07": win, "2026-12-08": win }, "2026-12-10").current).toBe(0);
  });
});
