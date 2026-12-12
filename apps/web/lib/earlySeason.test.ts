import { describe, it, expect } from "vitest";
import { EARLY_SEASON, PLAYER_STATS_2026, PROJECTED_PLAYERS_2026, ROOKIES_2026, ROOKIE_PROJECTIONS_2026 } from "@apron/data";
import { BASE_CONTRACTS, priorMinutesFor, priorMinutesAt, ageLineBpm, ageShiftBpm, ageMult, ageOf, adjustedAv } from "@/lib/league";

// The in-season blend's one number is a measurement
// (scripts/calibrate-early-season.mjs). These hold a re-run to the bar it
// cleared the first time: it helps on seasons it wasn't fit on, the weight
// doesn't depend much on how far in the season is, and believing the season
// outright is worse than the blend.
describe("early-season weight, backtested on five seasons", () => {
  it("covers five completed seasons and thousands of player-snapshots", () => {
    expect(EARLY_SEASON.seasons.length).toBeGreaterThanOrEqual(5);
    expect(EARLY_SEASON.pooled.n).toBeGreaterThan(5000);
  });

  it("puts the prior at roughly a thousand minutes of this season's play", () => {
    expect(EARLY_SEASON.priorMinutes).toBeGreaterThan(500);
    expect(EARLY_SEASON.priorMinutes).toBeLessThan(2000);
  });

  it("beats the prior alone on every season held out of the fit", () => {
    for (const s of EARLY_SEASON.leaveOneSeasonOut) expect(s.rmse, String(s.season)).toBeLessThan(s.priorOnly);
  });

  it("beats believing the season outright", () => {
    expect(EARLY_SEASON.pooled.rmse).toBeLessThan(EARLY_SEASON.pooled.seasonOnly);
  });

  it("finds about the same weight 8 games in as 38", () => {
    for (const c of EARLY_SEASON.byCutoff) {
      expect(c.M / EARLY_SEASON.priorMinutes, `~${c.games} games`).toBeGreaterThan(0.6);
      expect(c.M / EARLY_SEASON.priorMinutes, `~${c.games} games`).toBeLessThan(1.5);
      // and the pooled weight costs almost nothing against each cutoff's own best
      expect(c.atPooledM - c.rmse).toBeLessThan(0.01);
    }
  });
});

// A rookie's preseason read is a projection from draft slot and college, not
// three NBA seasons, and the same back-test says it is worth fewer minutes.
// Draft slot alone as the prior fits best at 525; the board's projection reads
// more than slot, so the board uses 750, between the fit and the veterans'.
describe("a rookie's weight, backtested on the rookies of the same five seasons", () => {
  const R = EARLY_SEASON.rookies;

  it("covers about two hundred rookie seasons", () => {
    expect(R.players).toBeGreaterThan(150);
    expect(R.pooled.n).toBeGreaterThan(600);
  });

  it("fits a rookie's prior at fewer minutes than a veteran's", () => {
    expect(R.pooled.M).toBeLessThan(EARLY_SEASON.priorMinutes);
  });

  it("uses a weight between the fit and the veterans'", () => {
    expect(R.priorMinutes).toBeGreaterThanOrEqual(R.pooled.M);
    expect(R.priorMinutes).toBeLessThan(EARLY_SEASON.priorMinutes);
  });

  it("at that weight, beats the veterans' weight and gives up under 0.01 to the fit", () => {
    expect(R.atPriorMinutes).toBeLessThan(R.atVeteranM);
    expect(R.atPriorMinutes - R.pooled.rmse).toBeLessThan(0.01);
  });

  it("beats draft slot alone in every season, and the veterans' weight in four of five", () => {
    for (const s of R.leaveOneSeasonOut) expect(s.atPriorMinutes, String(s.season)).toBeLessThan(s.priorOnly);
    // 2021-22 is the one that went the other way: 1.742 against 1.726.
    const better = R.leaveOneSeasonOut.filter((s) => s.atPriorMinutes < s.atVeteranM);
    expect(better.length).toBeGreaterThanOrEqual(4);
    for (const s of R.leaveOneSeasonOut) expect(s.atPriorMinutes - s.atVeteranM, String(s.season)).toBeLessThan(0.03);
  });
});

describe("who gets the rookie weight on the board", () => {
  it("the 2026 class does, and nobody with an NBA season behind him", () => {
    const rookies = ROOKIES_2026.filter((r) => r.playerId in ROOKIE_PROJECTIONS_2026 && !PLAYER_STATS_2026[r.playerId]?.mp);
    expect(rookies.length).toBeGreaterThan(40);
    for (const r of rookies) expect(priorMinutesFor(r.playerId), r.playerName).toBe(EARLY_SEASON.rookies.priorMinutes);
    // AJ Dybantsa, the first pick.
    expect(priorMinutesFor("dybanaj01")).toBe(750);
    for (const c of BASE_CONTRACTS) {
      if (PLAYER_STATS_2026[c.playerId]?.mp) expect(priorMinutesFor(c.playerId), c.playerName).toBe(EARLY_SEASON.startWeights.atRead);
    }
  });

  it("a projected player who is not a rookie keeps the veterans' weight", () => {
    // Returning veterans are projected too. They are not in the rookie file.
    const returning = Object.keys(PROJECTED_PLAYERS_2026).filter((id) => !(id in ROOKIE_PROJECTIONS_2026));
    expect(returning.length).toBeGreaterThan(0);
    for (const id of returning) expect(priorMinutesFor(id), id).toBe(EARLY_SEASON.startWeights.atRead);
  });
});

// The preseason read is three past seasons, and a player is not the age he
// was in them. Victor Wembanyama (season age 23) and Stephen Curry (38) were read the
// same way until Dec 11, 2026. Over the rest of five seasons, players of 22
// and 23 beat that read by 0.7 to 0.9 BPM and players of 31 to 34 fell short
// of it by 0.6 to 1.1.
describe("the age line on the preseason read", () => {
  const A = EARLY_SEASON.ageCurve;

  it("is fitted on the same samples as the weight", () => {
    expect(A.n).toBe(EARLY_SEASON.pooled.n);
  });

  it("takes about a seventh of a point of BPM a year, from a zero in the mid-twenties", () => {
    expect(A.slopePerYear).toBeLessThan(-0.1);
    expect(A.slopePerYear).toBeGreaterThan(-0.2);
    expect(A.zeroAt).toBeGreaterThan(25.5);
    expect(A.zeroAt).toBeLessThan(28);
  });

  it("says what the ages themselves say: the young beat the read, the old fall short of it", () => {
    for (const a of A.byAge) {
      const age = parseInt(a.age, 10);
      if (age <= 23) expect(a.restAgainstPrior, a.age).toBeGreaterThan(0.25);
      if (age >= 30) expect(a.restAgainstPrior, a.age).toBeLessThan(-0.5);
    }
  });

  it("is flat below 22 and above 34", () => {
    expect(ageLineBpm(19)).toBe(ageLineBpm(22));
    expect(ageLineBpm(40)).toBe(ageLineBpm(34));
    expect(ageLineBpm(22)).toBeGreaterThan(0.5);
    expect(ageLineBpm(34)).toBeLessThan(-0.9);
  });

  it("beats one weight alone in every season held out of the fit", () => {
    expect(A.heldOut.withCurve).toBeLessThan(A.heldOut.oneWeight - 0.04);
    expect(EARLY_SEASON.heldOutBySeason.length).toBe(EARLY_SEASON.seasons.length);
    for (const s of EARLY_SEASON.heldOutBySeason) expect(s.withCurve, String(s.season)).toBeLessThan(s.oneWeight);
  });

  it("finds about the same slope with any one season left out", () => {
    for (const s of EARLY_SEASON.heldOutBySeason) expect(Math.abs(s.slopePerYear - A.slopePerYear), String(s.season)).toBeLessThan(0.03);
  });

  it("gives way to the age multiplier past 32, so nobody is aged twice", () => {
    for (let age = 19; age <= 32; age++) expect(ageShiftBpm(age), String(age)).toBe(ageLineBpm(age));
    for (let age = 33; age <= 42; age++) {
      expect(ageMult(age), String(age)).toBeLessThan(1);
      expect(ageShiftBpm(age), String(age)).toBeLessThanOrEqual(0);
      expect(ageShiftBpm(age), String(age)).toBeGreaterThan(ageLineBpm(age));
    }
    expect(ageShiftBpm(35)).toBe(0);
  });
});

// One weight treats a hot start and a cold one alike. On the same samples a
// player ahead of his read mostly stayed ahead and one behind it mostly came
// back, so the read is worth fewer minutes against a hot start and more
// against a cold one.
describe("the weight by which way a player is going", () => {
  const W = EARLY_SEASON.startWeights;
  const veteran = BASE_CONTRACTS.find((c) => PLAYER_STATS_2026[c.playerId]?.mp && !(c.playerId in ROOKIE_PROJECTIONS_2026))!.playerId;

  it("is lighter for a hot start than at the read, and heavier for a cold one", () => {
    expect(W.hot).toBeLessThan(W.atRead);
    expect(W.cold).toBeGreaterThan(W.atRead);
    expect(priorMinutesAt(veteran, 0)).toBe(W.atRead);
    expect(priorMinutesAt(veteran, W.saturatesAt)).toBeCloseTo(W.hot, 6);
    expect(priorMinutesAt(veteran, 9)).toBeCloseTo(W.hot, 6);
    expect(priorMinutesAt(veteran, -W.saturatesAt)).toBeCloseTo(W.cold, 6);
    expect(priorMinutesAt(veteran, -9)).toBeCloseTo(W.cold, 6);
  });

  it("slides between them, so a player near his read is not thrown about by a game", () => {
    expect(W.saturatesAt).toBeGreaterThanOrEqual(1);
    let last = priorMinutesAt(veteran, -3);
    for (let gap = -3; gap <= 3; gap += 0.05) {
      const M = priorMinutesAt(veteran, gap);
      expect(M, gap.toFixed(2)).toBeLessThanOrEqual(last + 1e-9);
      // a twentieth of a point of BPM never moves the weight by a twentieth
      expect(last / M, gap.toFixed(2)).toBeLessThan(1.05);
      last = M;
    }
  });

  it("never lets playing worse raise a rating", () => {
    // The cold weight is under e times the weight at the read; past that the
    // blend would turn over. Checked directly at every sample size the season has.
    expect(W.cold / W.atRead).toBeLessThan(Math.E);
    for (const mp of [50, 150, 400, 700, 1200, 2000, 3000]) {
      for (const prior of [-3, 0, 4, 9]) {
        let last = -Infinity;
        for (let season = -12; season <= 15; season += 0.05) {
          const M = priorMinutesAt(veteran, season - prior);
          const blend = (prior * M + season * mp) / (M + mp);
          expect(blend, `${mp} minutes, read ${prior}, season ${season.toFixed(2)}`).toBeGreaterThanOrEqual(last);
          last = blend;
        }
      }
    }
  });

  it("beats one weight on the seasons held out, in four of five", () => {
    expect(W.heldOut.withCurveAndWeights).toBeLessThan(W.heldOut.withCurve - 0.01);
    const better = EARLY_SEASON.heldOutBySeason.filter((s) => s.withCurveAndWeights < s.withCurve);
    expect(better.length).toBeGreaterThanOrEqual(4);
    // 2022-23 is the one that went the other way: 1.592 against 1.590.
    for (const s of EARLY_SEASON.heldOutBySeason) expect(s.withCurveAndWeights - s.withCurve, String(s.season)).toBeLessThan(0.01);
  });

  it("leaves a rookie on his one weight", () => {
    for (const gap of [-4, -1, 0, 1, 4]) expect(priorMinutesAt("dybanaj01", gap)).toBe(EARLY_SEASON.rookies.priorMinutes);
  });
});

describe("what the two do on the board", () => {
  const by = (name: string) => BASE_CONTRACTS.find((c) => c.playerName === name)!;

  it("every rating is still a number from 0 to 100", () => {
    for (const c of BASE_CONTRACTS) {
      const av = adjustedAv(c);
      expect(Number.isFinite(av), c.playerName).toBe(true);
      expect(av, c.playerName).toBeGreaterThanOrEqual(0);
      expect(av, c.playerName).toBeLessThanOrEqual(100);
    }
  });

  it("ages are the ones the line was fitted on: Basketball-Reference's season age", () => {
    // ageOf is last season's table age plus one, which is this season's.
    expect(ageOf(by("Victor Wembanyama").playerId)).toBe(23);
    expect(ageOf(by("Stephen Curry").playerId)).toBe(38);
  });
});
