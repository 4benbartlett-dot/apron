import { describe, it, expect } from "vitest";
import CHECK from "../../../packages/data/src/rating-check.json";
import { AWARD_CREDIT, BASE_CONTRACTS, apronValueAt, impactComponents, impactScoreOf } from "@/lib/league";

// ---------------------------------------------------------------------------
// A RATING IS HELD TO WHAT HAPPENED AFTER IT.
//
// Rudy Gobert was a 71 in December 2026 with a BPM of 0.3: 17.6 of it was for
// All-NBA and All-Defensive teams. And a third of every rating was a read of
// 2025-26 that this season's games never touched, though its label said "this
// season". Both were scored on six days of the season against what players and
// teams then did (ratingCheckBuild.test.ts writes the file).
// ---------------------------------------------------------------------------

const by = (name: string) => BASE_CONTRACTS.find((c) => c.playerName === name && !c.deadMoney)!;

describe("the ratings against what followed", () => {
  it("the file scores the credit the board uses", () => {
    expect(CHECK.awardCredit).toBe(AWARD_CREDIT);
  });

  it("beat the ratings they replaced, for players and for teams, from every start day", () => {
    expect(CHECK.player.after).toBeLessThan(CHECK.player.before);
    expect(CHECK.team.after).toBeLessThan(CHECK.team.before);
    for (const d of CHECK.byDay) {
      expect(d.team.after, d.day).toBeLessThan(d.team.before);
      expect(d.player.after, d.day).toBeLessThan(d.player.before);
    }
  });

  it("players with the most award credit are rated about right", () => {
    // Full credit had them more than two points of BPM too high, none a little low.
    expect(CHECK.awardWinners.before).toBeLessThan(-2);
    expect(CHECK.awardWinners.noAwards).toBeGreaterThan(0);
    expect(Math.abs(CHECK.awardWinners.after)).toBeLessThan(0.6);
  });

  it("awards are worth a few points and no more", () => {
    for (const c of BASE_CONTRACTS) if (!c.deadMoney) {
      expect(impactComponents(c).accoladeBonus, c.playerName).toBeLessThanOrEqual(4.5);
      expect(apronValueAt(c, AWARD_CREDIT) - apronValueAt(c, 0), c.playerName).toBeLessThanOrEqual(4.6);
    }
  });
});

describe("this season counts against the whole rating", () => {
  it("the parts add up to the number shown", () => {
    for (const name of ["Victor Wembanyama", "Rudy Gobert", "Anthony Davis", "Cooper Flagg"]) {
      const c = by(name), k = impactComponents(c);
      const now = k.now ? k.startAv * (1 - k.now.share) + (50 + 3.6 * k.now.bpm) * k.now.share : k.startAv;
      expect(Math.round(now * k.ageMult + k.accoladeBonus), name).toBeCloseTo(impactScoreOf(c), -0.5);
      expect(k.startAv, name).toBeCloseTo(0.65 * k.historyAv + 0.35 * k.seasonAv, 6);
    }
  });

  it("a player with a third of a season behind him has about half his rating from it", () => {
    const { now } = impactComponents(by("Nikola Jokić"));
    expect(now!.share).toBeGreaterThan(0.25);
    expect(now!.share).toBeLessThan(0.75);
  });
});
