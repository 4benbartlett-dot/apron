import type { Contract, LeagueData } from "@apron/cba-engine";
import raw from "./contracts-2025-26.json";
import rookiesRaw from "./rookies-2026.json";
import transactionsRaw from "./transactions.json";
import manualMovesRaw from "./manual-moves.json";
import pendingTradesRaw from "./pending-trades.json";
import setOffsRaw from "./set-offs.json";
import guaranteesRaw from "./guarantees.json";
import tradeBonusesRaw from "./trade-bonuses.json";
import dailyPuzzlesRaw from "./daily-puzzles.json";
import retiredRaw from "./retired-2026.json";
import waivedRaw from "./waived-2025-26.json";
import impactRaw from "./impact-2026.json";
import teamStrengthRaw from "./team-strength-2026.json";
import positionsRaw from "./positions-2026.json";
import positionOverridesRaw from "./position-overrides-2026.json";
import rookieProjectionsRaw from "./rookie-projections-2026.json";
import returningFasRaw from "./returning-fas-2026.json";
import playerBioRaw from "./player-bio-2026.json";
import playerStatsRaw from "./player-stats-2026.json";
import playerDimsRaw from "./player-dimensions-2026.json";
import playerInjuriesRaw from "./player-injuries-2026.json";
import playerPedigreeRaw from "./player-pedigree-2026.json";
import playerHistoryRaw from "./player-history.json";
import recentAccoladesRaw from "./player-recent-accolades.json";
import extraContractsRaw from "./extra-contracts.json";
import spotracCapHitsRaw from "./spotrac-cap-hits-2026.json";
import spotracCapHits2027Raw from "./spotrac-cap-hits-2027.json";
import faOverridesRaw from "./fa-overrides.json";
import metaRaw from "./meta.json";
import upcomingRaw from "./upcoming-deadlines.json";
import extEligibleRaw from "./extension-eligible.json";
import draftPicksRaw from "./draft-picks.json";
import experienceRaw from "./experience.json";
import freeAgentsRaw from "./free-agents.json";
import signingsRaw from "./signings.json";
import ratingsRaw from "./ratings.json";
import rosterCorrectionsRaw from "./roster-corrections-2026.json";
import season2027Raw from "./season-2027.json";
import gameModelRaw from "./game-model-calibration.json";
import restRaw from "./rest-calibration.json";
import earlySeasonRaw from "./early-season-calibration.json";
import playerStats2027Raw from "./player-stats-2027.json";

/* --- Returning veterans (recently retired / overseas) as signable minimum free
 * agents. One curated record per player fans out into the maps below. --- */
interface ReturningFa {
  playerId: string; playerName: string; lastNbaTeam: string; notionalSalary: number;
  age: number; yos: number; primary: string; secondary?: string[];
  bpm: number; mpg: number;
  dims: { off: number; def: number; play: number; reb: number; space: number; rim: number; perd: number };
  archetype?: string;
}
const returningFas = (returningFasRaw as { players: ReturningFa[] }).players;
const rvNorm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, "").trim();
/** FA contract stubs: a 2025-26 salary and NO 2026-27 row makes each surface as
 * a free agent — a small non-Bird hold on his last team, signable by anyone. */
export const RETURNING_FA_CONTRACTS = returningFas.map((p) => ({
  playerId: p.playerId, playerName: p.playerName, teamId: p.lastNbaTeam,
  years: [{ leagueYear: "2025-26", salary: p.notionalSalary, guarantee: "full" }],
}));
const rvYos = Object.fromEntries(returningFas.map((p) => [p.playerId, p.yos]));
const rvBios = Object.fromEntries(returningFas.map((p) => [p.playerId, { age: p.age - 1 }]));
const rvPositions = Object.fromEntries(returningFas.map((p) => [p.playerId, p.primary]));
const rvSecondaries = Object.fromEntries(returningFas.filter((p) => p.secondary?.length).map((p) => [p.playerId, p.secondary!]));
const rvFaInfo = Object.fromEntries(returningFas.map((p) => [rvNorm(p.playerName), { name: p.playerName, team: p.lastNbaTeam, restriction: "UFA", birdStatus: "non_bird" as const }]));

/** Player years-of-service entering 2026-27 (Basketball-Reference). */
export const EXPERIENCE = { ...(experienceRaw as Record<string, number>), ...rvYos };

export interface PlayerRating {
  /** 0-99 OVR-style rating derived from Box Plus/Minus. */
  rating: number;
  vorp: number;
  bpm: number;
  mp: number;
}

/** Per-player value ratings (Basketball-Reference advanced, 2025-26). */
export const RATINGS = (ratingsRaw as { byId: Record<string, PlayerRating> }).byId;

export interface FreeAgentInfo {
  name: string;
  team: string;
  /** UFA / RFA / Two-Way. */
  restriction: string;
  /** "bird" | "early_bird" | "non_bird" | undefined. */
  birdStatus?: "bird" | "early_bird" | "non_bird";
}

/** 2026 free-agent Bird status + UFA/RFA, keyed by normalized name (Spotrac);
 * plus curated returning veterans (non-Bird UFAs). */
export const FREE_AGENT_INFO: Record<string, FreeAgentInfo> = {
  ...(freeAgentsRaw as { byName: Record<string, FreeAgentInfo> }).byName,
  ...rvFaInfo,
};

export interface SigningInfo {
  name: string;
  team: string;
  years: number;
  aav: number;
  total: number;
  status: string;
}

/**
 * 2026 signed free agents with structured new-deal terms (Spotrac's signed page)
 * — the authoritative source for the offseason's newest contracts. Keyed by
 * normalized name.
 */
export const SIGNINGS = (
  signingsRaw as { byName: Record<string, SigningInfo> }
).byName;

export interface Transaction {
  player: string;
  pos: string;
  date: string;
  type: string;
  detail: string;
  /** Curated rows carry their evidence: the source and the arithmetic. */
  why?: string;
}

/** Recent NBA transactions (Spotrac via Firecrawl). */
/** When the roster/transaction feeds were last pulled. */
export const DATA_AS_OF: string = (metaRaw as { rostersAsOf: string }).rostersAsOf;

/** Announced retirements effective end of 2025-26 (curated). */
export const RETIRED_2026: string[] = (retiredRaw as { players: string[] }).players;
/** Player impact (HYBRID metric) by playerId, plus the BPM→HYBRID fallback fit. */
export interface ImpactEntry {
  /** Apron Value (0-100, 50 = replacement, ~97 = league best). The display number. */
  av: number;
  /** Impact in points per 100 possessions (RAPMp-anchored, 0-centered). */
  pts: number;
  /** ± uncertainty band, in impact points. */
  unc: number;
  /** Prior-season minutes played (for minutes-weighted team projections). */
  mp?: number;
  /** RAPMp component (real on-court impact), when available. */
  rapmp?: number;
  /** Box BPM component, when available. */
  bpm?: number;
  /** MVP / All-NBA / High starter / Starter / Rotation / Depth. */
  tier: string;
  conf: string;
  /** "hybrid" = full box+RAPM; "box" = box-half fallback (approximate). */
  src: string;
}
export const IMPACT_2026: {
  bpmFallback: { slope: number; intercept: number };
  byId: Record<string, ImpactEntry>;
} = impactRaw as never;
export interface TeamStrength {
  /** Team Apron Value (minutes-weighted current roster). */
  av: number;
  /** Projected net rating from roster HYBRID. */
  projNrtg: number;
  /** 2025-26 actual net rating (context). */
  nrtg: number;
  /** 2025-26 actual wins (context). */
  w: number;
}
export const TEAM_STRENGTH_2026: Record<string, TeamStrength> =
  (teamStrengthRaw as { byTeam: Record<string, TeamStrength> }).byTeam;
/** Model-native projection calibration: projNrtg = intercept + rosterCoef·rosterScore
 * + fitCoef·teamFit, fit to actual net ratings (R²=0.75); wins = winsIntercept +
 * winsPerNrtg·projNrtg. */
export interface TeamCalibration {
  /** Weight on the rotation's talent score, in standard deviations. */
  talentZ: number;
  /** Weight on minutes-weighted perimeter defense, in standard deviations. */
  perdZ: number;
  /** Variance match: a conditional-mean fit under-disperses by construction, so
   * predictions are scaled until the league's spread equals the historical
   * spread of REAL team net ratings. Preserves ranking and the calibrated mean. */
  nrtgSpread: number;
  winsIntercept: number;
  winsPerNrtg: number;
  /** Measured out-of-sample error, for /accuracy to quote honestly. */
  cvRmseNrtg?: number;
  /** @deprecated pre-2026-07 shape: intercept + rosterCoef·talent + fitCoef·fit. */
  intercept?: number;
  rosterCoef?: number;
  fitCoef?: number;
}
export const TEAM_CALIBRATION: TeamCalibration =
  (teamStrengthRaw as { calibration: TeamCalibration }).calibration;

/* ---------------------------- THE SEASON BEING PLAYED ---------------------------- */

/** One game on the 2026-27 schedule; points only once it is final. */
export interface ScheduledGame { date: string; away: string; home: string; awayPts?: number; homePts?: number; }
/** A team's 2026-27 rating table to date (bref): nrtgAdj is schedule-adjusted. */
export interface SeasonRating { w: number; l: number; ortg: number; drtg: number; nrtg: number; nrtgAdj: number; }
/** The 2026-27 schedule and results (scripts/scrape-season.mjs). `asOf` is the
 * last date with a final score. */
export const SEASON_2027 = season2027Raw as { source: string; asOf: string | null; games: ScheduledGame[]; ratings: Record<string, SeasonRating> };

/** The single-game model's two constants, measured on a completed season
 * (scripts/calibrate-game-model.mjs): home-court points and the SD of a
 * game's margin around its expectation. */
export interface GameModelCalibration { season: string; games: number; hca: number; marginSd: number; brier: number; winsRmse: number; winsPerPointActual: number; winsPerPointModel: number; calibration: { n: number; predicted: number; actual: number }[]; caveat: string; }
export const GAME_MODEL = gameModelRaw as GameModelCalibration;

/** What playing the night before costs a team, in points, on five completed
 * seasons (scripts/calibrate-rest.mjs), and how often each side does it. */
export interface RestCalibration { games: number; backToBack: number; standardError: number; hca: number; hcaWithoutRest: number; share: { home: number; road: number }; bySeason: { season: string; points: number; brier: number; brierWithout: number }[]; heldOut: Record<"none" | "oneNumber" | "homeAndRoad", Record<"all" | "oneTeamTired", { games: number; rmse: number; brier: number; picked: number }>>; }
export const REST_MODEL = restRaw as RestCalibration;

/** Per-player 2026-27 statistical profile to date, same shape as
 * PLAYER_STATS_2026 (scripts/scrape-stats.mjs 2027). Small samples early. */
export const PLAYER_STATS_2027: Record<string, Record<string, number>> =
  (playerStats2027Raw as { byId: Record<string, Record<string, number>> }).byId;
export const PLAYER_STATS_2027_AS_OF: string | undefined = (playerStats2027Raw as { asOf?: string }).asOf;

/** How much a season to date should move a player's BPM, measured on five
 * past seasons (scripts/calibrate-early-season.mjs): the preseason read is
 * worth `priorMinutes` minutes of this season's play. */
export interface EarlySeasonFit { M: number; rmse: number; priorOnly: number; seasonOnly: number; n: number; }
export interface EarlySeasonCalibration {
  seasons: string[];
  priorMinutes: number;
  pooled: EarlySeasonFit;
  byCutoff: (EarlySeasonFit & { days: number; games: number; atPooledM: number })[];
  bySeason: (EarlySeasonFit & { season: number })[];
  leaveOneSeasonOut: { season: number; M: number; rmse: number; priorOnly: number }[];
  priorSlope: number;
  /** What three past seasons miss about a player's age: BPM added to his
   * preseason read, `slopePerYear × (age − zeroAt)` with age held to
   * `flatBelow`..`flatAbove`. `heldOut` is the rest-of-season error with one
   * weight, without the curve and with it. */
  ageCurve: {
    slopePerYear: number;
    zeroAt: number;
    flatBelow: number;
    flatAbove: number;
    n: number;
    heldOut: { oneWeight: number; withCurve: number };
    byAge: { age: string; n: number; restAgainstPrior: number }[];
  };
  /** The minutes a veteran's read is worth, by how his season compares with
   * it: `atRead` when he is playing to it, `hot` once he is `saturatesAt` BPM
   * above, `cold` once he is that far below. */
  startWeights: {
    atRead: number;
    hot: number;
    cold: number;
    saturatesAt: number;
    oneWeightWithCurve: number;
    heldOut: { withCurve: number; withCurveAndWeights: number };
  };
  /** Each season scored by a curve and weights fitted on the other four. */
  heldOutBySeason: { season: number; oneWeight: number; withCurve: number; withCurveAndWeights: number; slopePerYear: number; atRead: number; hot: number; cold: number; saturatesAt: number }[];
  /** Rookies, fitted apart: their prior is what draft slot alone said.
   * `priorMinutes` is the weight the board uses, `pooled.M` the fit. */
  rookies: {
    players: number;
    priorMinutes: number;
    atPriorMinutes: number;
    pooled: EarlySeasonFit;
    atVeteranM: number;
    curve: { M: number; rmse: number }[];
    leaveOneSeasonOut: { season: number; M: number; n: number; rmse: number; atPriorMinutes: number; atVeteranM: number; priorOnly: number }[];
  };
}
export const EARLY_SEASON = earlySeasonRaw as EarlySeasonCalibration;
const positionOverrides = positionOverridesRaw as {
  byId?: Record<string, string>;
  secondaryById?: Record<string, string[]>;
};
/** Projected value/fit/position for incoming rookies (no NBA sample yet) —
 * from draft slot + college production + scouting consensus. */
export interface RookieProjection {
  bpm: number;
  dims: { off: number; def: number; play: number; reb: number; space: number; rim: number; perd: number };
  secondary?: string[];
  archetype?: string;
  /** Projected rookie-season minutes/game from draft slot + readiness — a rookie
   * has no bio playing-time row, so without this he'd project to zero minutes. */
  mpg?: number;
}
export const ROOKIE_PROJECTIONS_2026: Record<string, RookieProjection> =
  (rookieProjectionsRaw as { byId: Record<string, RookieProjection> }).byId;
/** Value/fit/minutes projections for every player with NO current NBA sample —
 * rookies AND returning veterans — through one lookup the model consumes. */
export const PROJECTED_PLAYERS_2026: Record<string, RookieProjection> = {
  ...ROOKIE_PROJECTIONS_2026,
  ...Object.fromEntries(returningFas.map((p) => [p.playerId, { bpm: p.bpm, dims: p.dims, secondary: p.secondary, mpg: p.mpg, archetype: p.archetype }])),
};
const rookieSecondaries: Record<string, string[]> = Object.fromEntries(
  Object.entries(ROOKIE_PROJECTIONS_2026)
    .filter(([, r]) => r.secondary && r.secondary.length)
    .map(([id, r]) => [id, r.secondary!]),
);
/** Primary position (PG/SG/SF/PF/C) by playerId, near-full coverage —
 * data-driven (most-played spot from play-by-play minute shares) where
 * available, else Basketball-Reference's assigned position. Curated overrides
 * (position-overrides-2026.json) win where present. */
export const POSITIONS_2026: Record<string, string> = {
  ...(positionsRaw as { byId: Record<string, string> }).byId,
  ...(positionOverrides.byId ?? {}),
  ...rvPositions,
};
/** SECONDARY positions a player realistically plays. Base is the play-by-play
 * measure (spots he logged ≥12% of his minutes at); curated overrides fill the
 * ~250 rostered players the play-by-play table never measured and correct
 * role-blind cases (a small-ball five whose second spot is C, not SF). */
export const SECONDARY_POSITIONS_2026: Record<string, string[]> = {
  ...((positionsRaw as { secondaryById?: Record<string, string[]> }).secondaryById ?? {}),
  ...(positionOverrides.secondaryById ?? {}),
  ...rookieSecondaries,
  ...rvSecondaries,
};
/** Raw share of minutes at each position (PG/SG/SF/PF/C), where measured. */
export const POSITION_SHARES_2026: Record<string, Record<string, number>> =
  (positionsRaw as { sharesById?: Record<string, Record<string, number>> }).sharesById ?? {};
/** Per-player bio + availability (Basketball-Reference 2025-26): real age (for
 * the aging curve), games played + started, minutes, minutes/game. 100% of the
 * impact-model players are covered. */
export interface PlayerBio { age?: number; g?: number; gs?: number; mp?: number; mpg?: number; }
export const PLAYER_BIO_2026: Record<string, PlayerBio> = {
  ...(playerBioRaw as { byId: Record<string, PlayerBio> }).byId,
  ...rvBios,
};

/** Per-player 2025-26 statistical profile (Basketball-Reference advanced +
 * per-game rate/box stats) — the raw material behind the dimensional model. */
export const PLAYER_STATS_2026: Record<string, Record<string, number>> =
  (playerStatsRaw as { byId: Record<string, Record<string, number>> }).byId;

/** Dimensional player model, each 0-100: offense, defense, playmaking,
 * rebounding, spacing, rim protection, perimeter defense, plus usage. Derived
 * from the statistical profile and used by the team-fit engine. */
export interface PlayerDims { off: number; def: number; play: number; reb: number; space: number; rim: number; perd: number; usg: number; }
export const PLAYER_DIMENSIONS_2026: Record<string, PlayerDims> =
  (playerDimsRaw as { byId: Record<string, PlayerDims> }).byId;

/** Real, current injury facts (Basketball-Reference injury report): the actual
 * reported injury, its date, and — for the majors that carry into 2026-27 — a
 * standard-recovery estimate of games missed to start the season. Not a
 * probabilistic "injury prone" tag; the real thing. */
/** `gamesOut`: games he is expected to miss from the day of the pull. `basis`
 * says where that came from (a stated timeline, the injury type, …); `onset`
 * is the earliest date seen for an ongoing injury, since bref's date is the
 * latest update. */
/** `gamesOut` is what he misses of the `gamesLeft` his team has on the day of
 * the pull, `back` the game he returns for, and `basis` what it rests on
 * (scripts/injury-timeline.mjs). */
export interface PlayerInjury { name: string; team: string; date: string; onset?: string; until?: string; desc: string; type: string; status: string; gamesOut: number; gamesLeft?: number; basis?: string; back?: string; }
export const PLAYER_INJURIES_2026: Record<string, PlayerInjury> =
  (playerInjuriesRaw as { byId: Record<string, PlayerInjury> }).byId;
/** Games a healthy player has left from the day of the pull (82 before
 * opening night), one number for the league. A row has its own team's. */
export const PLAYER_INJURIES_GAMES_LEFT: number =
  (playerInjuriesRaw as { gamesLeft?: number }).gamesLeft ?? 82;

/** Star PEDIGREE (82orBust peak rating + accolades) — the signal that an
 * established star stays a star even when his aged or injury-shortened current
 * season understates him. The value model floors current impact at the
 * age-decayed pedigree. */
export interface PlayerPedigree { peakOvr: number; an1: number; an2: number; an3: number; ad: number; as: number; mvp: number; dpoy: number; roy: number; smoy: number; mip: number; ring: number; fame: number; }
export const PLAYER_PEDIGREE_2026: Record<string, PlayerPedigree> =
  (playerPedigreeRaw as { byId: Record<string, PlayerPedigree> }).byId;

/** Prior-season advanced stats (2023-24, 2024-25) by playerId, so a player's
 * value can lean on his recent BODY OF WORK, not one aged/injured season. */
export interface SeasonLine { bpm?: number; vorp?: number; mp?: number; g?: number; per?: number; ws?: number; }
export const PLAYER_HISTORY: Record<string, Record<string, SeasonLine>> =
  (playerHistoryRaw as { byId: Record<string, Record<string, SeasonLine>> }).byId;

/** Last-three-season All-NBA / All-Defensive selections, recency- and
 * team-level-weighted — proof a player is STILL elite, not just was. Weighted
 * above career totals in the value model. */
export interface RecentAccolades { nba: number; def: number; }
export const PLAYER_RECENT_ACCOLADES: Record<string, RecentAccolades> =
  (recentAccoladesRaw as { byId: Record<string, RecentAccolades> }).byId;
/** Sheet stubs for real signings with no scraped 2025-26 row (see file note).
 * `years` is usually empty — the signings feed books the new deal onto the stub
 * — but a stub for a player who was TRADED rather than signed carries his real
 * salary rows, since no signing row will ever supply them. */
export interface ExtraContract {
  playerId: string;
  playerName: string;
  teamId: string;
  years: { leagueYear: string; salary: number; guarantee: string }[];
  why?: string;
}
export const EXTRA_CONTRACTS: ExtraContract[] =
  (extraContractsRaw as { players: ExtraContract[] }).players;

/** A player's 2026-27 row on Spotrac's cap table (scrape-external-rosters.mjs).
 * `cap` is their cap hit (base + likely incentives); `unlikely` is what Art.
 * VII §2(e)(1)(i) adds back for Apron Team Salary. */
export interface SpotracCapHit {
  name: string;
  team: string;
  cap: number;
  base: number;
  likely: number;
  unlikely: number;
  /** A paid trade bonus, prorated onto the cap hit of each remaining season. */
  tradeBonus?: number;
  type?: string;
  nonGuaranteed?: boolean;
  /** Set when Spotrac's pages no longer list the player at all and his
   * guaranteed figure was kept on file: the last day they listed it. */
  carriedFrom?: string;
}
export const SPOTRAC_CAP_HITS_2026: Record<string, SpotracCapHit> =
  (spotracCapHitsRaw as { byName: Record<string, SpotracCapHit> }).byName;
/** The same, for 2027-28 — the filed second season of a deal the sheet laid
 * out from a reported total. */
export const SPOTRAC_CAP_HITS_2027: Record<string, SpotracCapHit> =
  (spotracCapHits2027Raw as { byName: Record<string, SpotracCapHit> }).byName;
/** Waived DURING 2025-26 (before the transactions window) — no FA hold. */
export const WAIVED_2025_26: string[] = (waivedRaw as { players: { name: string }[] }).players.map((p) => p.name);
/** Audited roster corrections (Jul 2026). Waived players who are unsigned UFAs,
 * dead-money charges that are wrong/stale, and resolved RFA offer sheets. */
export interface WaivedFreeAgent { playerId: string; name: string; priorTeam: string; lastSalary: number; note?: string; }
export const WAIVED_FREE_AGENTS: WaivedFreeAgent[] = (rosterCorrectionsRaw as { waivedFreeAgents: WaivedFreeAgent[] }).waivedFreeAgents;
export const SUPPRESS_DEAD_CAP: string[] = (rosterCorrectionsRaw as { suppressDeadCap: string[] }).suppressDeadCap;
export const RESOLVED_OFFER_SHEETS: string[] = (rosterCorrectionsRaw as { resolvedOfferSheets: string[] }).resolvedOfferSheets;
/** Agreed signings a team can't legally execute yet on the reconciled sheet —
 * held out of the cap books (player keeps his old-team hold) until the feed
 * shows the cap-clearing move or corrected terms. */
export const PENDING_SIGNINGS: string[] = (rosterCorrectionsRaw as { pendingSignings?: string[] }).pendingSignings ?? [];
/** Curated free-agent feed corrections, keyed by normalized name. */
export interface FaOverride {
  birdStatus?: string;
  /** Filed annual raise rate, when the reported total cannot settle it on its own. */
  raise?: number;
  tradeKickerPct?: number;
  /** Who holds the option on the deal's last season, when the signing row
   * leaves it out or has it wrong. */
  option?: "player_option" | "team_option" | "mutual_option";
  /** How much of that option is guaranteed, when it isn't all of it. */
  optionGuaranteed?: number;
  /** Filed salaries of the seasons after next, for a deal whose raises aren't
   * the same every season, so that its total and its first two seasons don't
   * settle the rest. */
  seasons?: Record<string, number>;
  why?: string;
}
export const FA_OVERRIDES: Record<string, FaOverride> = (faOverridesRaw as { byName: Record<string, FaOverride> }).byName;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Sep 02, 2026" → "2026-09-02" ("" when unparseable, which sorts last). */
export function transactionIso(date: string): string {
  const m = date.match(/([A-Z][a-z]{2})\s+(\d{1,2}),\s*(\d{4})/);
  const month = m ? MONTHS.indexOf(m[1]!) : -1;
  return m && month >= 0 ? `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2]!.padStart(2, "0")}` : "";
}

// One feed, newest first. Every consumer that says "the first row per player
// wins" means the NEWEST row, and the two files this merges are each ordered
// that way on their own — but a curated move filed after the last scrape
// used to sit behind July's feed rows regardless of its date, so a player
// with any earlier feed row could never be moved by a later manual one. The
// sort is stable, so on the same day a feed row still beats a manual one: the
// feed carrying a move the curated file anticipated supersedes it.
const ALL_ROWS: Transaction[] = [
  ...(transactionsRaw as { transactions: Transaction[] }).transactions,
  ...(manualMovesRaw as { transactions: Transaction[] }).transactions,
].sort((a, b) => transactionIso(b.date).localeCompare(transactionIso(a.date)));

/** A trade the teams have agreed to and the league has not approved
 * (pending-trades.json), with the feed's rows for it. */
export interface PendingTrade {
  id: string;
  /** The day it was reported, which is the day Spotrac files it under. */
  agreed: string;
  /** The last day someone looked for word that it is official. */
  checked: string;
  teams: string[];
  players: string[];
  /** What it is waiting on, in a sentence for the page. */
  status: string;
  why: string;
  sources: { outlet: string; url: string }[];
  rows: Transaction[];
}
const isRowOf = (p: Omit<PendingTrade, "rows">, t: Transaction) =>
  t.type === "Trade" && transactionIso(t.date) === p.agreed && p.players.includes(t.player);

export const PENDING_TRADES: PendingTrade[] = (pendingTradesRaw as { trades: Omit<PendingTrade, "rows">[] }).trades.map((p) => ({
  ...p,
  rows: ALL_ROWS.filter((t) => isRowOf(p, t)),
}));

/** What has happened. A trade that is only agreed is not in it, so it moves
 * nobody: on Dec 29, 2026 the feed had Anthony Davis in Golden State while
 * Washington, with fifteen players, had yet to clear a place for the three
 * coming back. */
export const TRANSACTIONS: Transaction[] = ALL_ROWS.filter((t) => !PENDING_TRADES.some((p) => isRowOf(p, t)));

export interface DeadlineRow {
  date: string;
  player: string;
  team: string;
  kind: string;
  /** The season the decision is about ("2027-28"). Missing on a window kept
   * from a pull before Dec 26, 2026. */
  season?: string;
  amount: number;
  note: string;
}

/** Upcoming option/guarantee decision deadlines (Spotrac via Firecrawl). */
export const UPCOMING_DEADLINES = (
  upcomingRaw as { rows: DeadlineRow[] }
).rows;

/** Extension-eligible players (Spotrac via Firecrawl). */
export const EXTENSION_ELIGIBLE = (
  extEligibleRaw as { rows: DeadlineRow[] }
).rows;

export interface DraftPick {
  year: number;
  headline: string;
  detail: string;
}
export interface TeamPicks {
  incoming: DraftPick[];
  outgoing: DraftPick[];
}

import tradeExceptionsRaw from "./trade-exceptions.json";

export interface TradeException {
  team: string;
  player: string;
  amount: number;
  expires: string;
  original?: number;
  singleSource?: boolean;
}

/** Active traded-player exceptions (Spotrac × SalarySwish, cross-checked). */
export const TRADE_EXCEPTIONS = (
  tradeExceptionsRaw as { asOf: string; rows: TradeException[] }
).rows;

import feedTeamStateRaw from "./feed-team-state.json";

export interface FeedTeamState {
  /** Used cap room this July — NT/TP-MLE + BAE are dead for the year. */
  operatedUnderCap?: boolean;
  /** Dollars of each exception the feed already spent. */
  roomMleUsed?: number;
  consumedNtmle?: number;
  consumedTpmle?: number;
  /** Who the taxpayer mid-level signed, and the day of the feed's signing row.
   * From then on the team is out of restriction-table rows A–F for the season
   * (Art. VII §2(e)(2)(iii)(B)). */
  taxpayerMidLevel?: { player: string; signed: string };
  /** The full mid-level, used on two seasons or fewer and no more than the
   * taxpayer amount. The team may still go over the first apron, and if it
   * does it is deemed to have used the taxpayer mid-level instead (Art. VII
   * §6(f)(5)). Until then rows A–F are open to it. */
  midLevelWithinTaxpayer?: { player: string; signed: string };
  consumedBae?: number;
  /** Hard cap already triggered in-world (NT-MLE/BAE/S&T → 1A, TP-MLE → 2A). */
  inWorldHardCap?: "first_apron" | "second_apron" | "none";
  /** Short human label for what triggered it, e.g. "Walker Kessler sign-and-trade". */
  hardCapSource?: string;
  /** FA names (lowercase) whose holds the team demonstrably renounced. */
  forcedRenounced?: string[];
  /**
   * A cap-clearing move that is REPORTED but not yet in the feed, when the
   * team's own books cannot close without one. This is the only forward-looking
   * field in the file and it is deliberately inert: nothing applies it to a
   * sheet, because an expected waive is not a waive. It exists so a reader
   * looking at an impossible-looking cap sheet is told what everyone covering
   * the team already knows, with the source attached.
   */
  pendingRelief?: {
    /** The ONLY public-facing field: one plain line naming the way out. */
    short: string;
    /** Provenance — the arithmetic and the sourcing. Never rendered. */
    text: string;
    source: string;
    asOf: string;
  };
  confidence?: string;
  rationale?: string;
}

/** Audited per-team offseason state from the feed (room usage, consumed
 * exceptions, in-world hard caps, forced renounces). */
export const FEED_TEAM_STATE = (
  feedTeamStateRaw as { asOf: string; teams: Record<string, FeedTeamState> }
).teams;

export {
  FIRST_ENCUMBRANCES,
  PICK_LEDGER_TEAMS,
  ACQUIRED_PICKS,
  TRADEABLE_DRAFT_YEARS,
  firstEncumbranceOf,
  hasAcquiredFirst,
  type FirstEncumbrance,
  type FirstEncumbranceStatus,
  type AcquiredPick,
} from "./pick-encumbrances";

import { withForfeitures } from "./rulings";
export {
  SECOND_APRON_SEASONS,
  FROZEN_FIRSTS,
  frozenFirstOf,
  type SecondApronSeason,
  type FrozenFirst,
} from "./second-apron";
export { BI_ANNUAL_USES, biAnnualBarFor, type BiAnnualUse } from "./bi-annual";
export { CAP_PROJECTION, scaledToCap } from "./cap-projection";
export * from "./schema";

export {
  LEAGUE_RULINGS,
  AMENDED_CONTRACTS,
  PICK_FORFEITURES,
  forfeituresOf,
  rulingDateLabel,
  possessive as teamPossessive,
  type LeagueRuling,
  type RulingPenalty,
  type RulingSource,
  type PickForfeiture,
} from "./rulings";

/** Future draft-pick ledger by team (RealGM via Firecrawl), with the league's
 * forfeitures laid over it — the scrape cannot know about a pick that has no
 * counterparty, and re-running it must not lose one. */
export const DRAFT_PICKS: Record<string, TeamPicks> = withForfeitures(
  (draftPicksRaw as { teams: Record<string, TeamPicks> }).teams,
  (code) => (raw as { teams: { id: string; name: string }[] }).teams.find((t) => t.id === code)?.name ?? code,
);

export {
  PICK_RIGHTS,
  swapRightsOf,
  ownFirstSwapsOf,
  type TeamPickRights,
  type OwnFirstObligation,
  type PickHolding,
  type Favorable,
} from "./pick-rights";

/**
 * Real NBA contract data, scraped from Basketball-Reference per-team contract
 * pages. Each contract carries multi-year base salaries (2025-26 … 2030-31), so
 * the active league year can be selected by the consumer. Team totals include
 * some non-guaranteed/dead-money rows pending a guarantee pass.
 */
export const LEAGUE_2025_26 = raw as unknown as LeagueData;

/** 2026 draft class as rookie-scale contracts (2026-27, salaries approximate). */
export const ROOKIES_2026 = rookiesRaw as unknown as Contract[];

export function getLeagueData(): LeagueData {
  return LEAGUE_2025_26;
}

/** One season's set-off against a waived contract (Art. XXVII), with its
 * evidence. The app computes the amount; this file says who, when and why. */
export interface SetOffEntry {
  player: string;
  firstTeam: string;
  subsequentTeam: string;
  /** The Salary Cap Year the money was earned in. */
  season: string;
  /** What the new team pays him that season. */
  earned: number;
  /** The Salary Cap Year the first contract was terminated in. */
  terminatedIn: string;
  yearsOfServiceAtTermination: number;
  /** Seasons the first team stretched the money over, if it did. */
  stretchedOver?: number;
  why: string;
}
export const SET_OFFS: SetOffEntry[] = (setOffsRaw as { setOffs: SetOffEntry[] }).setOffs;
/** Waived players paid by another team where no set-off is taken, each with the reason. */
export const SET_OFFS_NOT_APPLIED: { player: string; firstTeam: string; why: string }[] =
  (setOffsRaw as { notApplied: { player: string; firstTeam: string; why: string }[] }).notApplied;

/** A season that isn't fully guaranteed, with its evidence. */
export interface GuaranteeEntry {
  player: string;
  /** Who he was with when the entry was written; the sheet has where he is. */
  team: string;
  season: string;
  /** Dollars of it that are his whatever happens to the contract. */
  guaranteed: number;
  /** First day (ISO) the rest is guaranteed if he is still under contract. */
  fullOn?: string;
  /** What the season pays him, where that is more than it counts for and his
   * years of service aren't on file. */
  pays?: number;
  why: string;
}
export const GUARANTEES: GuaranteeEntry[] = (guaranteesRaw as { seasons: GuaranteeEntry[] }).seasons;
/** Players an outside page shows as not guaranteed who are, each with the reason. */
export const GUARANTEES_NOT_APPLIED: { player: string; team: string; season: string; why: string }[] =
  (guaranteesRaw as { notApplied: { player: string; team: string; season: string; why: string }[] }).notApplied;

/** A contract that pays the player a bonus if he is traded. */
export interface TradeBonusEntry {
  player: string;
  /** Share of the pay still to be earned on the day of the trade. */
  pct: number;
  /** A dollar limit the contract sets. */
  max?: number;
  /** The share of the cap a Higher Max rookie extension started at. */
  maxSalaryPct?: number;
  /** How Hoops Rumors sets him apart: already at the maximum, or an
   * extension that hasn't started. */
  listed?: "at_max" | "extension";
}
export const TRADE_BONUSES = (tradeBonusesRaw as { bonuses: TradeBonusEntry[] }).bonuses;
/** Bonuses a trade this season has paid, or the player gave up. */
export const TRADE_BONUSES_SETTLED = (tradeBonusesRaw as { settled: { player: string; why: string }[] }).settled;

/* ------------------------------ The Daily ------------------------------ */

/** Something a team sends in a daily puzzle: a player, or a pick. */
export interface PuzzleAsset {
  /** A player's name, or a pick ("Its own 2029 first-round pick"). */
  name: string;
  /** This season's salary. Absent for a pick. */
  salary?: number;
  /** How and when he got here, when the sheet says. */
  note?: string;
}
export interface PuzzleSide {
  team: string;
  teamName: string;
  /** Apron salary before the trade. */
  payroll: number;
  /** Where that sits against the cap and the aprons. */
  position: string;
  /** "Hard-capped at the first apron", or null. */
  hardCap: string | null;
  /** Apron salary if the trade went through. */
  after: number;
  /** Trade exceptions the team has not used, largest first. */
  exceptions: number[];
  sends: PuzzleAsset[];
}
/** One puzzle: a real trade, and the one rule that stops it (or none). */
export interface DailyPuzzle {
  date: string;
  n: number;
  sides: [PuzzleSide, PuzzleSide];
  /** A provision id (the rules index), or "legal". */
  answer: string;
  /** Six choices, the answer among them, "legal" always last. */
  options: string[];
  /** The board's words for the block. Empty when the trade is legal. */
  reason: string;
  citation: string;
  /** For each wrong choice, why that rule is not what stops this trade. */
  whyNot: Record<string, string>;
  /** 1 warm-up, 2 standard, 3 hard. */
  level: 1 | 2 | 3;
  /** The trade as a share token (?t=). */
  token: string;
}
/** The four lines a payroll is measured against, for the puzzle's ruler. */
export interface DailyLines {
  cap: number;
  tax: number;
  firstApron: number;
  secondApron: number;
}
/** A day of the Daily: its number and its five trades, easiest first. */
export interface DailyDay {
  date: string;
  n: number;
  puzzles: DailyPuzzle[];
}
/** The stored days, oldest first. Written by dailyPuzzleBuild.test.ts in the web app. */
export const DAILY_DAYS: DailyDay[] = (dailyPuzzlesRaw as unknown as { days?: DailyDay[] }).days ?? [];
export const DAILY_LINES: DailyLines = (dailyPuzzlesRaw as unknown as { lines: DailyLines }).lines;
