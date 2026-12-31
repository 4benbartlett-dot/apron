import { getLeagueData, AMENDED_CONTRACTS, GUARANTEES, TRADE_BONUSES, TRADE_BONUSES_SETTLED, SET_OFFS, ROOKIES_2026, ROOKIE_PROJECTIONS_2026, TRANSACTIONS, EXPERIENCE, FREE_AGENT_INFO, SIGNINGS, RATINGS, EXTENSION_ELIGIBLE, RETIRED_2026, WAIVED_2025_26, FA_OVERRIDES, EXTRA_CONTRACTS, IMPACT_2026, POSITIONS_2026, SECONDARY_POSITIONS_2026, POSITION_SHARES_2026, PLAYER_BIO_2026, PLAYER_DIMENSIONS_2026, type PlayerDims, PLAYER_INJURIES_2026, PLAYER_INJURIES_GAMES_LEFT, type PlayerInjury, PLAYER_PEDIGREE_2026, PLAYER_RECENT_ACCOLADES, PLAYER_HISTORY, PLAYER_STATS_2026, TEAM_STRENGTH_2026, TEAM_CALIBRATION, type TeamStrength, firstEncumbranceOf, FEED_TEAM_STATE, TRADE_EXCEPTIONS, TRADEABLE_DRAFT_YEARS, PROJECTED_PLAYERS_2026, RETURNING_FA_CONTRACTS, DATA_AS_OF, biAnnualBarFor, SPOTRAC_CAP_HITS_2026, SPOTRAC_CAP_HITS_2027, SEASON_2027, GAME_MODEL, REST_MODEL, PLAYER_STATS_2027, EARLY_SEASON, type Transaction } from "@apron/data";
import { WAIVED_FREE_AGENTS, SUPPRESS_DEAD_CAP, RESOLVED_OFFER_SHEETS, PENDING_SIGNINGS } from "@apron/data";
import {
  SEASON_2026_27,
  SEASON_2025_26,
  LEAGUE_CONSTANTS,
  setOff,
  CALENDAR_2026_27,
  leaguePhaseOn,
  tradeTimingOn,
  isRegularSeason,
  regularSeasonDays,
  seasonDaysLeft,
  lastSeasonEndBy,
  salaryForYear,
  capHold,
  stretchProvision,
  stretchOn,
  seasonFrom,
  extensionRoutes,
  type Stretch,
  validateTrade,
  postSeasonWindow,
  shortDate,
  ASSIGNMENT_EXCEPTIONS,
  assignmentCharge,
  arrivalSalary,
  tradeBonusOn,
  matchableIncoming,
  usesExpandedPiece,
  remainingSeasons,
  spendingPower,
  apronTeamSalary,
  teamSalary,
  tradeSalaryForYear,
  WAIVER_DAYS,
  daysEarned,
  outgoingTradeSalary,
  fullyGuaranteedFrom,
  securedSalary,
  type BirdStatus,
  type Contract,
  type ContractYear,
  type LeagueConstants,
  type LeagueData,
  type TaxpayerMidLevelUse,
  type LeaguePhase,
  type MechanismId,
  type Team,
  type TradeTiming,
  type AssignmentException,
  type ExceptionUse,
  type TpeUse,
  type Trade,
  type TradeVerdict,
} from "@apron/cba-engine";
import { shortPlayerName } from "./names";
import { feedIso, daysBetween, dayBefore } from "./feedDate";
import { posteriorRating, simulateSeason, type SimGame, type SimTeam, type TeamOutlook } from "./seasonSim";

/** A first name one source spells out and the sheet does not. Spotrac's feed
 * and cap pages say "Cameron Thomas"; the contract sheet, the stats and the
 * reporting say Cam. The feed joins on the name, so his Nov. 30 signing with
 * Utah matched nobody until this said they are one player. */
const SAME_PLAYER: Record<string, string> = {
  "cameron thomas": "cam thomas",
};
/** The same table for the letters-only join the signings pass uses. */
const SAME_PLAYER_BARE: Record<string, string> = Object.fromEntries(
  Object.entries(SAME_PLAYER).map(([from, to]) => [from.replace(/ /g, ""), to.replace(/ /g, "")]),
);

/** Normalize a player name for joining across data sources. */
export function normName(name: string): string {
  const k = plainName(name);
  return SAME_PLAYER[k] ?? k;
}
function plainName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    // A Cyrillic е is what "ё" leaves behind once its diaeresis is stripped —
    // the scraped sheet spells Egor Dёmin with one, and no other source does.
    .replace(/\u0435/g, "e")
    .replace(/[.'’`-]/g, "")
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Sim "today" — anchored to the data snapshot (2026 free agency opened 6/30). */
// The sim's "today" tracks the roster snapshot (packages/data meta rostersAsOf),
// so an extension window that has opened by the data's date is honored and this
// never drifts stale again. Parsed as local midnight to match parseMDY dates.
const SIM_TODAY = (() => {
  const [y, m, d] = DATA_AS_OF.split("-").map(Number);
  return new Date(y ?? 2026, (m ?? 7) - 1, d ?? 1);
})();

/** The sim's "today" as ISO yyyy-mm-dd — the date every session move is made
 * on, and the `date` the boards hand validateTrade (Art. VII §2(e)(2)(ii)). */
export const SIM_DATE: string = DATA_AS_OF;

/** The league year's dates. Every date-driven rule, label and countdown in the
 * app reads this one table (packages/cba-engine/src/constants/2026-27.ts). */
export const CALENDAR = CALENDAR_2026_27;

/** The 2026-27 trade deadline (Feb. 11, 3 p.m. ET; reported with the
 * league's key dates). The board's "at the deadline" mode trades on it. */
export const TRADE_DEADLINE = CALENDAR.tradeDeadline;

/** Where the league year stands on the sim's day: offseason, camp, the season
 * before Dec. 15, Dec. 15 to the deadline, after the deadline, or postseason. */
export const SIM_PHASE: LeaguePhase = leaguePhaseOn(SIM_DATE, CALENDAR);

/** Whether the sim's day is inside the Regular Season. Rules that differ in
 * season (the 15-man roster, no sign-and-trades, minimums paid by the day)
 * ask this, not a date. */
export const IN_SEASON: boolean = isRegularSeason(SIM_DATE, CALENDAR);

/** Standard contracts a team may carry: 21 from the day after its season ends
 * until the day before the next one starts, 15 in season (Art. XXIX). */
export const ROSTER_LIMIT = { offseason: 21, season: 15 } as const;
export const rosterLimitOn = (date: string = SIM_DATE): number =>
  isRegularSeason(date, CALENDAR) ? ROSTER_LIMIT.season : ROSTER_LIMIT.offseason;

/** Which window a trade date falls in, for the minimum-player aggregation
 * limit that is off from Dec. 15 through the deadline (Art. VII §6(j)(4)(ii)). */
export function tradeTiming(date: string): TradeTiming {
  return tradeTimingOn(date, CALENDAR);
}

/** The last day of the most recent Regular Season to have ended by the data's
 * date (Apr. 12, 2026, until the 2026-27 season ends). A Standard TPE lives
 * exactly one year, so a ledger row's ARISE date is its expiry minus a year;
 * its first-apron limit attaches only after the Regular Season that FOLLOWS
 * it (§6(j)(1)(i)), so a row is row-F restricted when it arose on or before
 * this day and dormant when it arose after. Read off the calendar, so the
 * line moves by itself on Apr. 12, 2027. */
const ROW_F_ATTACHED_THROUGH = lastSeasonEndBy(DATA_AS_OF, [SEASON_2025_26.calendar, CALENDAR]) ?? "";

/** Whether using this TPE is a restriction-table row-F first-apron transaction:
 * it can't leave the team over the first apron, and using it hard-caps the team
 * there for the year (§2(e) row F, §6(j)(1)(i)). True for Regular-Season-arisen
 * standing TPEs; false for current-offseason-arisen and same-offseason-minted
 * ones. Falls back to `preExisting` for legacy plans that predate the flag. */
export const isRowFCapped = (s: { preExisting: boolean; firstApronCap?: boolean }) =>
  s.firstApronCap ?? s.preExisting;

function parseMDY(s: string): Date | null {
  const m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2])) : null;
}
/** Player → the date their extension window OPENS (Spotrac). Extension
 * eligibility is date-gated: a player isn't eligible until that date arrives, so
 * you can't extend a just-drafted rookie, or a vet like Anthony Davis whose
 * window opens weeks from now. */
const EXT_ELIGIBLE_DATE = new Map(
  EXTENSION_ELIGIBLE.map((r) => [normName(r.player), parseMDY(r.date)] as const),
);
/** Players the feed shows extending since July. (Bey's has only the row that
 * says "Agreed to"; Spotrac never posted the signing.) An extended
 * contract starts its count again: no sooner than the second anniversary of
 * the extension, and never when the extension covers one or two seasons
 * (Art. VII §7(a)(1)). */
export const EXTENDED_THIS_YEAR: ReadonlySet<string> = new Set(
  TRANSACTIONS.filter((t) => t.type === "Signing" && /^(Signed|Agreed)\b.*\bcontract extension\b/i.test(t.detail)).map((t) => normName(t.player)),
);
export function isExtensionEligible(playerName: string): boolean {
  if (EXTENDED_THIS_YEAR.has(normName(playerName))) return false;
  const d = EXT_ELIGIBLE_DATE.get(normName(playerName));
  return d != null && d.getTime() <= SIM_TODAY.getTime();
}

/**
 * Restricted vs. unrestricted status DERIVED from qualifying-offer transactions:
 * a tendered QO makes a player a Restricted FA; a declined QO makes him an
 * Unrestricted FA. This is the authoritative mechanism — the RFA status exists
 * *because* the team tendered the qualifying offer.
 */
const QO_STATUS: Record<string, "RFA" | "UFA"> = (() => {
  const m: Record<string, "RFA" | "UFA"> = {};
  for (const t of TRANSACTIONS) {
    if (t.type !== "Qualifying Offer") continue;
    const k = normName(t.player);
    if (/tendered/i.test(t.detail)) m[k] = "RFA";
    else if (/declined/i.test(t.detail)) m[k] = "UFA";
  }
  return m;
})();
export function faTypeOf(playerName: string): string | undefined {
  const k = normName(playerName);
  return QO_STATUS[k] ?? FREE_AGENT_INFO[k]?.restriction;
}

/**
 * Players who DECLINED their 2026-27 option (player or team option) — they
 * become free agents, so their 2026-27 salary is stripped from the base data
 * (Basketball-Reference still lists the option year as if it were guaranteed).
 */
/**
 * Players whose reported deal is an EXTENSION (e.g. a pre-moratorium extension
 * of an expiring contract, signed in the old league year). Per CBA Art. VII
 * §8(f), an extension is immediately trade-eligible unless it exceeds
 * extend-and-trade limits — the Dec-15 free-agent freeze does NOT apply.
 */
const EXTENSION_DEALS = new Set(
  TRANSACTIONS.filter(
    (t) => (t.type === "Signing" || t.type === "Re-sign") && /extension/i.test(t.detail),
  ).map((t) => normName(t.player)),
);

/** §8(f)(i) trade restriction for a freshly-extended player: 6 months only if
 * the extension exceeds extend-and-trade limits (first-year salary beyond 120%
 * of the final prior-year salary / estimated average, or a 5+ season deal). */
function extensionRestriction(
  priorFinalSalary: number,
  y1: number,
  years: number,
): string | undefined {
  const limit = Math.max(priorFinalSalary * 1.2, C.estimatedAverageSalary * 1.2);
  return years >= 5 || y1 > limit + 1
    ? "extended beyond extend-and-trade limits (not trade-eligible for 6 months)"
    : undefined;
}

const OPTION_DECLINED = new Set(
  TRANSACTIONS.filter(
    (t) => t.type === "Option" && /declined/i.test(t.detail) && /2026-27/.test(t.detail),
  ).map((t) => normName(t.player)),
);

/** A team option declined for a LATER season — the Oct 31 rookie-scale
 * deadline: "Minnesota Timberwolves (MIN) declined $7.67 million Team Option
 * for 2027-28". He is still under contract this season; the declined season
 * and everything after it is money nobody owes (Cody Williams, Pacôme Dadiet
 * become 2027 unrestricted free agents, Art. XI §4(a)). Newest row wins. */
const OPTION_DECLINED_LATER = (() => {
  const out = new Map<string, string>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Option" || !/declined/i.test(t.detail)) continue;
    const m = t.detail.match(/Option for (20\d\d)-\d\d/i);
    if (!m) continue;
    const season = `${m[1]}-${String(Number(m[1]!.slice(2)) + 1).padStart(2, "0")}`;
    if (season <= "2026-27") continue; // this season's declines are OPTION_DECLINED
    const k = normName(t.player);
    if (!out.has(k)) out.set(k, season);
  }
  return out;
})();

/** Active league year: the new 2026-27 season (free agency open). */
export const YEAR = "2026-27";
export const C: LeagueConstants = SEASON_2026_27;

const FA_RESTRICTION =
  "signed as a free agent this offseason (not trade-eligible until Dec. 15)";

/** Seasons shown in the multi-year cap sheet. */
export const CAP_SHEET_YEARS = ["2026-27", "2027-28", "2028-29", "2029-30"] as const;
/** Rough cap projection past the official years (~7%/yr growth). */
export function projectedCap(year: string): number {
  const n = Number(year.slice(0, 4)) - Number(YEAR.slice(0, 4));
  return Math.round(C.salaryCap * Math.pow(1.07, Math.max(0, n)));
}

const base = getLeagueData();
export const TEAMS: Team[] = base.teams;
const VALID_TEAMS = new Set(TEAMS.map((t) => t.id));
export const TEAM_IDS: string[] = [...TEAMS]
  .map((t) => t.id)
  .sort((a, b) => a.localeCompare(b));

const TWO_WORD_CITIES = ["Los Angeles", "New York", "New Orleans", "Golden State", "San Antonio", "Oklahoma City"];
/** "Portland Trail Blazers" → "Trail Blazers"; "Los Angeles Lakers" → "Lakers". */
export function teamNickname(id: string): string {
  const n = teamMeta(id).name;
  const cut = TWO_WORD_CITIES.some((c) => n.startsWith(c)) ? 2 : 1;
  return n.split(" ").slice(cut).join(" ") || n;
}
/** Sort team ids alphabetically by nickname (Bucks, Bulls, Cavaliers…). */
export const byNickname = (a: string, b: string) => teamNickname(a).localeCompare(teamNickname(b));

const teamById = new Map<string, Team>(TEAMS.map((t) => [t.id, t]));
export function teamMeta(id: string): Team {
  return teamById.get(id) ?? { id, name: id };
}

// Spotrac tricodes that differ from our standard codes.
const SPOTRAC_TO_STD: Record<string, string> = {
  WSH: "WAS",
  NO: "NOP",
  NOH: "NOP",
  NY: "NYK",
  GS: "GSW",
  SA: "SAS",
  UTAH: "UTA",
  PHO: "PHX",
  BRK: "BKN",
  CHO: "CHA",
};
const stdTeam = (code: string) =>
  SPOTRAC_TO_STD[code.toUpperCase()] ?? code.toUpperCase();

function norm(s: string): string {
  const k = s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z]/g, "");
  return SAME_PLAYER_BARE[k] ?? k;
}

/** Normalized name with any generational suffix dropped — matched as a whole
 * token, so a surname that merely ends in "v" or "ii" is left alone. */
const dropSuffix = (name: string) => norm(name.replace(/\s+(jr|sr|ii|iii|iv|v)\.?$/i, ""));

function preferred(a: Contract, b: Contract): Contract {
  const a27 = salaryForYear(a, "2026-27");
  const b27 = salaryForYear(b, "2026-27");
  if (a27 !== b27) return a27 > b27 ? a : b;
  return salaryForYear(a, "2025-26") >= salaryForYear(b, "2025-26") ? a : b;
}

/** A waived-and-stretched cap charge reads as 3+ seasons of IDENTICAL
 * salary — real contracts have raises. (Lillard's $22.5M×5 on Milwaukee's
 * books vs. his actual Portland deal is the canonical case.) */
function looksStretched(c: Contract): boolean {
  const sals = c.years.filter((y) => y.salary > 0).map((y) => y.salary);
  return sals.length >= 3 && new Set(sals).size === 1;
}

/** Single-row dead money: a flat multi-year charge for a player who did NOT
 * appear in the 2025-26 season (no Basketball-Reference row) — JaVale McGee's
 * $2.2M×3 on Dallas, Rubio's $425k×2 buyout remnant on Cleveland. The
 * no-appearance guard matters because this source also lists some ACTIVE
 * contracts as flat AAV (Quickley's $32.5M×4 is a real deal, and he played). */
function looksDeadSolo(c: Contract): boolean {
  const sals = c.years.filter((y) => y.salary > 0).map((y) => y.salary);
  if (sals.length < 2 || new Set(sals).size !== 1) return false;
  // No standard contract pays less than the rookie minimum ($1,272,870 in
  // 2025-26), so a flat multi-season row under $1M is a stretch remnant even
  // for a player who appeared last season — E.J. Liddell played for
  // Brooklyn on a two-way and his Phoenix row ($706,898 a season, the
  // Aug 2024 stretch) read as a live Sun at that salary.
  if (sals[0]! < 1_000_000) return true;
  if (RATINGS[c.playerId]) return false; // played in 2025-26 → a real player
  return sals.length >= 3;
}

/** The source cap sheets carry BOTH a stretched player's dead-money charge
 * (on the team that waived him) and his real contract. Keep the real one as
 * the player; keep dead charges on the paying team's books, flagged, under a
 * synthetic id so nothing roster-shaped ever picks them up. */
function dedupe(contracts: Contract[]): Contract[] {
  const groups = new Map<string, Contract[]>();
  for (const c of contracts) {
    const g = groups.get(c.playerId);
    if (g) g.push(c);
    else groups.set(c.playerId, [c]);
  }
  const out: Contract[] = [];
  for (const [pid, rows] of groups) {
    if (rows.length === 1) {
      const only = rows[0]!;
      out.push(looksDeadSolo(only) ? { ...only, deadMoney: true } : only);
      continue;
    }
    const real = rows.filter((r) => !looksStretched(r));
    // Active row: the non-stretch one if exactly identifiable, else the old
    // higher-salary tiebreak among candidates.
    const pool = real.length >= 1 ? real : rows;
    let active = pool[0]!;
    for (const r of pool.slice(1)) active = preferred(active, r);
    out.push(active);
    for (const r of rows) {
      if (r === active) continue;
      out.push({
        ...r,
        playerId: `${pid}::dead-${r.teamId}`,
        deadMoney: true,
      });
    }
  }
  return out;
}

const cloneContract = (c: Contract): Contract => ({ ...c, years: [...c.years] });

// 2026 draftees by normalized name: a draft-night trade of one moves RIGHTS,
// not a sheet contract, so the veteran pass must never resolve it — least of
// all via the surname fallback (Braden Smith's rights deal "from Chicago"
// surname-matched CHI's Jalen Smith and shipped him to IND). The rookie pass
// (rookiesAfterTrades) owns these rows.
const ROOKIE_CLASS_2026 = new Set(ROOKIES_2026.map((r) => norm(r.playerName)));

/** Apply recent trades (Spotrac feed): move traded players to their new team. */
function applyTrades(contracts: Contract[]): { contracts: Contract[]; moved: string[] } {
  const cloned = contracts.map(cloneContract);
  const byName = new Map<string, Contract>();
  for (const c of cloned) {
    if (c.deadMoney) continue;
    const k = norm(c.playerName);
    if (!byName.has(k)) byName.set(k, c);
  }
  const seen = new Set<string>();
  const moved: string[] = [];
  for (const t of TRANSACTIONS) {
    if (t.type !== "Trade") continue;
    const k = norm(t.player);
    const m = t.detail.match(/Traded to [^(]*\(([A-Za-z]{2,4})\)/);
    if (!m) continue;
    const dest = stdTeam(m[1]);
    if (!VALID_TEAMS.has(dest)) continue;
    let c = byName.get(k);
    if (!c && !ROOKIE_CLASS_2026.has(k)) {
      // Name-variant fallback (the Nicolas/Nic Claxton class of miss): the
      // trade prose and the contract sheet disagree on the first name. Match
      // by suffix-aware surname + the trade's FROM team, only when unique.
      const fromM = t.detail.match(/from [^(]*\(([A-Za-z]{2,4})\)/);
      const from = fromM ? stdTeam(fromM[1]!) : null;
      if (from && VALID_TEAMS.has(from)) {
        const surname = norm(shortPlayerName(t.player));
        const candidates = cloned.filter(
          (x) => !x.deadMoney && x.teamId === from && norm(shortPlayerName(x.playerName)) === surname,
        );
        if (candidates.length === 1) c = candidates[0];
      }
    }
    // Newest-first feed: the first row that RESOLVES to a player wins — key
    // the seen-set on his contract id so a re-listed older trade under a
    // variant spelling can't move him again (or back).
    const seenKey = c ? c.playerId : k;
    if (seen.has(seenKey)) continue;
    seen.add(seenKey);
    if (c && c.teamId !== dest) {
      c.teamId = dest;
      moved.push(`${c.playerName} → ${dest}`);
    }
  }
  return { contracts: cloned, moved };
}

/**
 * A camp invite: an Exhibit 10 (the feed writes "via Exhibit 10" or "- Exhibit
 * 10") or its veteran twin, an Exhibit 9. Both are non-guaranteed minimums
 * that sit off every public cap page until the player makes the team —
 * Spotrac's apron tracker carries none of them, and neither does this sheet.
 * The Knicks signed five veterans to Exhibit 9s on Sep 16 (Bruce Brown, Drew
 * Eubanks, Wiseman, Agbaji, Konchar); their tracker did not move.
 */
export const isCampDeal = (detail: string) => /Exhibit (?:9|10)\b/i.test(detail);

/**
 * Players whose NEWEST signing row is a camp invite. The filed deal is the
 * camp deal whatever an earlier "agreed" row said: Lonnie Walker's Aug 5
 * minimum with Denver was filed Sep 10 as an Exhibit 9. Checked by both
 * signing passes, because Spotrac's signed-FA page lists an Exhibit 10 as an
 * ordinary one-year minimum (Dillon Jones, $2,449,421 "Official") — which put
 * him on Philadelphia's sheet and Philadelphia over the first apron.
 */
const CAMP_INVITES = (() => {
  const out = new Set<string>();
  const decided = new Set<string>();
  // The newest row decides even when an older one priced the deal: Walker's
  // Aug 5 "1 year $3.29 million" was the reported figure for what Hoops
  // Rumors, on filing day, called a non-guaranteed camp deal. Koloko's July
  // row is the same shape (and Spotrac filed it under Atlanta, his old team).
  for (const t of TRANSACTIONS) {
    if (t.type !== "Signing" && t.type !== "Re-sign") continue;
    const k = normName(t.player);
    if (decided.has(k)) continue;
    decided.add(k);
    if (isCampDeal(t.detail)) out.add(k);
  }
  return out;
})();

/** Players whose NEWEST signing row is a two-way: no cap salary, whatever
 * Spotrac's signed-FA page prints for the deal ($678,882, half the rookie
 * minimum, which applySignedFA was booking as team salary — Jalen Wilson,
 * Amari Williams, Rupert, Love, Watkins). */
const TWO_WAY_LATEST = (() => {
  const out = new Set<string>();
  const decided = new Set<string>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Signing" && t.type !== "Re-sign") continue;
    const k = normName(t.player);
    if (decided.has(k)) continue;
    decided.add(k);
    if (/two-way contract/i.test(t.detail)) out.add(k);
  }
  return out;
})();

/**
 * Rows whose 2026-27 figure the sheet BACK-SOLVED — from a reported term and
 * total at an assumed raise shape, from a rounded "$2.41 million" in feed
 * prose, from an exercised option's rounded amount. These are the rows a filed
 * figure may replace (applyFiledSalaries); a scraped sheet row or a curated
 * stated salary is never in here.
 */
const BACK_SOLVED = new Set<string>();
/** The rows among them whose seasons were ALL laid out from a reported total.
 * On the others only this season was rounded, and the later ones are the
 * sheet's own: Jordan Walsh's option was "$2.41 million" in the feed, and the
 * $3,795 of rounding used to be moved onto his extension. */
const LAID_OUT = new Set<string>();
/** The feed gives a total to the nearest $10,000. */
const FEED_ROUNDING = 5_000;
/** Rows a curated manual-moves row states outright — never replaced. */
const CURATED_STATED = new Set<string>();
/** Rows whose 2026-27 an identity corrected (a likely bonus left out, unlikely
 * money folded in, a trade bonus's proration): their later seasons are the
 * scraped sheet's, which carried the same mistake forward. */
const IDENTITY_CORRECTED = new Set<string>();

/**
 * Apply free-agent signings (Spotrac feed): give signed players their new
 * 2026-27 deal on the right team. This is what removes them from the free-agent
 * pool (and the cap-hold count) once they've actually re-signed.
 */
function applySignings(contracts: Contract[]): { contracts: Contract[]; signed: string[] } {
  const cloned = contracts.map(cloneContract);
  const byName = new Map<string, Contract>();
  for (const c of cloned) {
    if (c.deadMoney) continue;
    const k = norm(c.playerName);
    if (!byName.has(k)) byName.set(k, c);
  }
  const seen = new Set<string>();
  const signed: string[] = [];
  for (const t of TRANSACTIONS) {
    if (t.type !== "Signing" && t.type !== "Re-sign") continue;
    if (PENDING_SIGNING.has(normName(t.player))) continue;
    if (CAMP_INVITES.has(normName(t.player))) continue;
    // Two-way deals carry no cap salary — move the player out of the FA pool
    // (old team keeps no hold) into the new team's two-way slot.
    if (/two-way contract/i.test(t.detail)) {
      const k = norm(t.player);
      const teamM = t.detail.match(/with\s+[A-Za-z0-9 .'&-]+\(([A-Za-z]{2,4})\)/);
      const c = byName.get(k);
      if (seen.has(k) || !teamM || !c) continue;
      const team = stdTeam(teamM[1]!);
      if (!VALID_TEAMS.has(team)) continue;
      seen.add(k);
      // A two-way is not where a waived player's guaranteed money went. Cam
      // Whitmore was waived and stretched by Cleveland on Aug 28 and signed a
      // Denver two-way on Sep 18; moving his row to Denver carried the
      // $5,458,310 with it and erased Cleveland's $1,819,437 × 3. His old row
      // stays where it is for applyReleases to turn into Cleveland's dead
      // money, and the two-way is its own salary-less row under his real id.
      const waived = LAST_RELEASE.get(normName(t.player));
      if (waived && feedIso(t.date) >= waived && salaryForYear(c, YEAR) > 0) {
        cloned.push({
          ...cloneContract(c),
          teamId: team,
          years: c.years.filter((y) => y.leagueYear < YEAR),
          signedUsing: "Two-Way",
          twoWay: true,
          restriction: undefined,
        });
        c.playerId = `${c.playerId}-deadcap`;
        signed.push(`${c.playerName} → ${team} (two-way; ${c.teamId} keeps his dead money)`);
        continue;
      }
      c.teamId = team;
      c.signedUsing = "Two-Way";
      c.restriction = undefined;
      // No cap salary on a two-way: Jett Howard's declined-option year and a
      // stub's placeholder both rode along to the new team as team salary.
      c.years = c.years.filter((y) => y.leagueYear < YEAR);
      signed.push(`${c.playerName} → ${team} (two-way)`);
      continue;
    }
    // Must be an actual term/dollar contract (skip qualifying offers, options…).
    if (!/\d+\s*year|\$[\d.]+\s*million/i.test(t.detail)) continue;
    // An Exhibit 10 is a camp invite: non-guaranteed, off every public cap
    // page until the player makes the team. The feed writes one with a term
    // and a dollar figure ("1 year $1.36 million … via Exhibit 10"), which is
    // exactly the shape of a real signing.
    if (isCampDeal(t.detail)) continue;
    // A pending RFA offer sheet isn't a signing yet — the incumbent can match
    // (Quinten Post: MEM sheet, GSW right to match). He stays an RFA with his
    // hold until the feed reports a resolution.
    if (/via Offer Sheet/i.test(t.detail) && /right to match/i.test(t.detail)) continue;
    const k = norm(t.player);
    if (seen.has(k)) continue;
    seen.add(k);
    const teamM = t.detail.match(/with\s+[A-Za-z0-9 .'&-]+\(([A-Za-z]{2,4})\)/);
    if (!teamM) continue;
    const team = stdTeam(teamM[1]);
    if (!VALID_TEAMS.has(team)) continue;
    let c = byName.get(k);
    if (!c && !ROOKIE_CLASS_2026.has(k)) {
      // Generational suffix: the feed says "Robert Williams III", the contract
      // sheet says "Robert Williams", and his 3yr/$43.5M extension quietly went
      // nowhere — Portland short $13.8M and carrying a cap hold for a player
      // under contract. Match on the name with the suffix dropped, and only
      // when it is unique: a sheet holding both a Sr. and a Jr. must not guess.
      const bare = dropSuffix(t.player);
      const suffixMatches = cloned.filter(
        (x) => !x.deadMoney && dropSuffix(x.playerName) === bare,
      );
      if (suffixMatches.length === 1) c = suffixMatches[0];
    }
    if (!c && !ROOKIE_CLASS_2026.has(k)) {
      // Name-variant fallback, the signing-side twin of the one in applyTrades:
      // the feed and the contract sheet disagree on the first name, so the deal
      // silently never lands and the team's sheet is short a real salary. The
      // two live cases are Nah'Shon/Bones Hyland (MIN) and Mohamed/Mo Bamba
      // (UTA). Scoped to players ALREADY ON the signing team, and only when
      // unique there: a league-wide surname match resolves "Pete Nance → MIL"
      // to Larry Nance Jr. in Cleveland and "Alijah Martin → TOR" to Tyrese
      // Martin in Brooklyn. Those two need curated stubs, not a guess.
      const surname = norm(shortPlayerName(t.player));
      const candidates = cloned.filter(
        (x) =>
          !x.deadMoney &&
          x.teamId === team &&
          norm(shortPlayerName(x.playerName)) === surname &&
          !x.years.some((y) => y.leagueYear === YEAR && y.salary > 0),
      );
      if (candidates.length === 1) c = candidates[0];
    }
    if (!c) continue; // unmatched signings skipped to avoid bad duplicates
    // Spotrac labels some re-signings "extension." A true extension of an
    // already-signed player adds FUTURE years — don't overwrite his current
    // year; but an "extension"/re-sign of a FREE AGENT (no current-year salary)
    // is exactly what puts him under contract for 2026-27.
    const hasCurrent = c.years.some((y) => y.leagueYear === YEAR && y.salary > 0);
    if (/extension/i.test(t.detail) && hasCurrent) continue;
    const yearsM = t.detail.match(/(\d+)\s*year/);
    const totalM = t.detail.match(/\$([\d.]+)\s*million/);
    const yrs = yearsM ? Number(yearsM[1]) : 1;
    const total = totalM ? Number(totalM[1]) * 1_000_000 : 0;
    const aav =
      total > 0 ? Math.round(total / yrs) : (C.minimumSalaries[5] ?? 2_800_000);
    const raise = raiseFor(c.playerName, c.teamId, team, aav, yrs);
    c.teamId = TRADED_AFTER_SIGNING.get(normName(c.playerName)) ?? team;
    const prior = c.years.find((y) => y.leagueYear === "2025-26")?.salary ?? 0;
    const rows =
      /via 2nd-round exception/i.test(t.detail) && total > 0
        ? secondRoundExceptionYears(total, yrs)
        : dealFromAav(aav, yrs, raise);
    if (rows.length === 1)
      rows[0] = { ...rows[0]!, salary: deemedMinSalary(c.playerId, rows[0]!.salary, 1) };
    c.years = [...c.years.filter((y) => y.leagueYear < YEAR), ...rows];
    BACK_SOLVED.add(c.playerId);
    LAID_OUT.add(c.playerId);
    // An extension of an expiring deal (signed pre-moratorium) is NOT a free-
    // agent signing — no Dec-15 freeze; only the §8(f) extend-and-trade test.
    c.restriction = /extension/i.test(t.detail)
      ? extensionRestriction(prior, rows[0]!.salary, yrs)
      : FA_RESTRICTION;
    // A Standard NBA Contract signed as a free agent: what the 0/1-YOS apron
    // addback (Art. VII §2(d)(1)(i)(F)) keys on.
    c.signedAsFreeAgent = !/extension/i.test(t.detail);
    // Capture a trade bonus (kicker) if the deal mentions one.
    const kickM = t.detail.match(/([\d.]+)\s*%\s*Trade Bonus/i);
    if (kickM) c.tradeKickerPct = Number(kickM[1]) / 100;
    const kickOverride = FA_OVERRIDES[normName(c.playerName)]?.tradeKickerPct;
    if (kickOverride != null) c.tradeKickerPct = kickOverride;
    signed.push(`${c.playerName} → ${team}`);
  }
  return { contracts: cloned, signed };
}

/**
 * Annual-raise cap for a signing (Art. II §5(a)): 8% of the first-year salary
 * on a Bird or Early-Bird re-signing with the player's own team, 5% on
 * everything else (cap room, the exceptions, Non-Bird). Reported deals are
 * quoted as term + total, so the raise rate is what back-solves year one —
 * assuming 5% on an 8% deal overstates the first-year cap hit by ~4%. The
 * 4yr/$184,756,320 Bird max Austin Reaves was reported to have agreed to is
 * the clean case: at 8% year one is exactly $41,240,250, the 25% max, and at
 * 5% it reads $42,966,586. (He signed for $180,000,000, with that first year
 * and smaller raises: `seasons` in fa-overrides.json.)
 */
export function raiseFor(
  playerName: string,
  priorTeam: string,
  newTeam: string,
  aav: number,
  term: number,
): number {
  const k = normName(playerName);
  // The filed rate, where it is known and the total alone cannot say. Harden's
  // 3yr/$96.54M is a Bird re-signing that COULD raise at 8%, and back-solved
  // that way books $29,796,296; Spotrac's Cleveland figure rose by exactly
  // $30,647,619 the day it was filed, which is $96,540,000 / 3.15 — 5% raises.
  const filed = FA_OVERRIDES[k]?.raise;
  if (filed != null) return filed;
  if (priorTeam !== newTeam) return 0.05; // outside signing — never 8%
  // Matching an offer sheet copies the other team's terms, which are capped at
  // 5% raises however big the sheet is — check BEFORE the size heuristic below,
  // which would otherwise read a large sheet as a Bird re-sign.
  if (OFFER_SHEET_DEALS.has(k)) return 0.05;
  const bird =
    (FA_OVERRIDES[k]?.birdStatus as BirdStatus | undefined) ??
    FREE_AGENT_INFO[k]?.birdStatus ??
    "bird";
  if (bird === "non_bird") return 0.05;
  // Own free agents are not automatically Bird signings: a team can re-sign its
  // own player with an EXCEPTION, and exception deals raise at 5%. The feed
  // gives us term + total, never the mechanism, so we infer it from size —
  // above the Non-Taxpayer MLE no exception can pay the deal, so it has to be
  // Bird rights (or room, which also raises at 5%, but a team with room isn't
  // re-signing its own star at a premium). At or below the MLE we stay at 5%,
  // which is what keeps Kelly Oubre's partial NT-MLE booking at its exact
  // $8,048,780 and Luke Kennard's taxpayer MLE at exactly $6,064,000 — and
  // what keeps a MATCHED OFFER SHEET (signed by the other team with room or an
  // exception, e.g. Spencer Jones) off the 8% path.
  const n = Math.max(1, Math.min(term || 1, 5));
  const y1At5 = (aav * n) / (n + (0.05 * n * (n - 1)) / 2);
  return y1At5 > C.nonTaxpayerMLE ? 0.08 : 0.05;
}

/**
 * Season rows for a new deal from its AAV + term, back-solving the first-year
 * salary from the deal's raise rate (so the multi-year cap sheet is real and
 * the year-1 hit isn't overstated by using the flat average).
 */
export function dealFromAav(aav: number, term: number, raise = 0.05): ContractYear[] {
  const n = Math.max(1, Math.min(term || 1, 5));
  const y1 = (aav * n) / (n + (raise * n * (n - 1)) / 2);
  const start = Number(YEAR.slice(0, 4));
  return Array.from({ length: n }, (_, k) => ({
    leagueYear: `${start + k}-${String((start + 1 + k) % 100).padStart(2, "0")}`,
    salary: Math.round(y1 * (1 + raise * k)),
    guarantee: "full" as const,
  }));
}

/**
 * Apply the structured signed-free-agent feed (Spotrac's signed page) — the most
 * up-to-date source of the offseason's newest deals. Rebuilds each signed
 * player's contract as a real MULTI-YEAR deal (term + AAV → raised year rows).
 */
// RFA offer sheets awaiting the incumbent's match decision: the structured
// signings feed lists them as plain agreed deals, but the player isn't moved
// until the sheet resolves. TRANSACTIONS is newest-first, so the first
// signing row per player is the latest word — pending only if THAT row is
// still the unmatched sheet.
const PENDING_OFFER_SHEET = new Set<string>();
const RESOLVED_OFFERS = new Set(RESOLVED_OFFER_SHEETS.map(normName));
// Agreed deals a team can't legally EXECUTE yet on our reconciled sheet (e.g.
// Nance's IND minimum, which would sit over Indiana's Oubre first-apron hard
// cap): booked as pending — the player keeps his old team + FA hold, no new
// charge — until the feed shows the cap-clearing move or corrected terms.
// Curated in roster-corrections-2026.json (pendingSignings).
const PENDING_SIGNING = new Set(PENDING_SIGNINGS.map(normName));
/**
 * Players whose 2026-27 deal came out of an OFFER SHEET — matched or not.
 *
 * An offer sheet is written by the OTHER team, out of its room or an exception,
 * so its annual raises are capped at 5% no matter how large the sheet is; the
 * incumbent that matches takes those terms verbatim (Art. XI §5). Matching
 * therefore never produces an 8% Bird deal, even though the player ends up
 * re-signed with his own team. raiseFor's size heuristic would otherwise read a
 * sheet above the Non-Taxpayer MLE as "too big to be an exception, must be
 * Bird" and book 8%. No such sheet exists in the 2026 window — Spencer Jones'
 * $6M and Moussa Cissé's $2.4M both sit far below the line — so this is a guard
 * against the next one, not a fix for a live mis-booking.
 */
/** Players whose deal the feed says came via the second-round exception. */
const SECOND_ROUND_EXCEPTION = new Set(
  TRANSACTIONS.filter((t) => (t.type === "Signing" || t.type === "Re-sign") && /via 2nd-round exception/i.test(t.detail)).map((t) => normName(t.player)),
);
const OFFER_SHEET_DEALS = new Set<string>();
{
  const decided = new Set<string>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Signing" && t.type !== "Re-sign") continue;
    const k = normName(t.player);
    if (decided.has(k)) continue;
    decided.add(k);
    // Either phrasing of a sheet: the pending one ("… via Offer Sheet. DEN has
    // the right to match") or its resolution ("… by matching Offer Sheet from
    // OKC" / "via matched Offer Sheet from NYK").
    if (/offer sheet/i.test(t.detail)) OFFER_SHEET_DEALS.add(k);
    // A resolved offer sheet (old team declined to match) lets the new deal
    // apply, so the player leaves his old team's cap hold — e.g. Quinten Post.
    if (/via Offer Sheet/i.test(t.detail) && /right to match/i.test(t.detail) && !RESOLVED_OFFERS.has(k)) PENDING_OFFER_SHEET.add(k);
  }
}

/**
 * Where a player went by trade after his newest signing. The signed-deals
 * pass puts a player on the team he signed with, and until Dec 16, 2026 that
 * was always where he still was: nobody who signs in July can be traded before
 * Dec 15. Rui Hachimura signed with the Clippers on Jul 6 and went to Denver
 * in the Aaron Gordon trade the day after his freeze lifted, and the sheet
 * left him, and his $14 million, in Los Angeles. A trade on the day of the
 * signing is a sign-and-trade, which the signed deal already files with the
 * team that got him.
 */
const TRADED_AFTER_SIGNING = (() => {
  const day = (t: Transaction) => Date.parse(t.date);
  const signedOn = new Map<string, number>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Signing" && t.type !== "Re-sign") continue;
    const k = normName(t.player);
    if (!signedOn.has(k)) signedOn.set(k, day(t)); // newest first
  }
  const out = new Map<string, string>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Trade") continue;
    const k = normName(t.player);
    const signed = signedOn.get(k);
    if (out.has(k) || signed == null || !(day(t) > signed)) continue;
    const dest = stdTeam(t.detail.match(/Traded to [^(]*\(([A-Za-z]{2,4})\)/)?.[1] ?? "");
    if (VALID_TEAMS.has(dest)) out.set(k, dest);
  }
  return out;
})();

function applySignedFA(contracts: Contract[]): { contracts: Contract[]; signed: string[] } {
  const signed: string[] = [];
  const out = contracts.map((c) => {
    if (c.deadMoney) return c;
    const s = SIGNINGS[normName(c.playerName)];
    if (!s || !s.aav || s.aav <= 0) return c;
    if (PENDING_OFFER_SHEET.has(normName(c.playerName))) return c;
    if (PENDING_SIGNING.has(normName(c.playerName))) return c;
    if (CAMP_INVITES.has(normName(c.playerName))) return c;
    if (TWO_WAY_LATEST.has(normName(c.playerName))) return c;
    // A vet EXTENSION of a player still under contract adds FUTURE years —
    // replacing YEAR-forward would overwrite his real current salary.
    const hasCurrent = c.years.some((y) => y.leagueYear === YEAR && y.salary > 0);
    if (hasCurrent && EXTENSION_DEALS.has(normName(c.playerName))) return c;
    const signedWith = stdTeam(s.team);
    if (!VALID_TEAMS.has(signedWith)) return c;
    const team = TRADED_AFTER_SIGNING.get(normName(c.playerName)) ?? signedWith;
    signed.push(`${c.playerName} → ${team}`);
    // The signed-FA page carries a second-round-exception deal as a plain
    // term and total; the transactions row says what it is.
    const rows = SECOND_ROUND_EXCEPTION.has(normName(c.playerName))
      ? secondRoundExceptionYears(s.total, s.years)
      : dealFromAav(
          s.aav,
          s.years,
          raiseFor(c.playerName, c.teamId, signedWith, s.aav, s.years),
        );
    if (rows.length === 1)
      rows[0] = { ...rows[0]!, salary: deemedMinSalary(c.playerId, rows[0]!.salary, 1) };
    const prior = c.years.find((y) => y.leagueYear === "2025-26")?.salary ?? 0;
    BACK_SOLVED.add(c.playerId);
    LAID_OUT.add(c.playerId);
    return {
      ...cloneContract(c),
      teamId: team,
      // Keep past seasons; the new deal replaces this year forward.
      years: [...c.years.filter((y) => y.leagueYear < YEAR), ...rows],
      // Extensions (pre-moratorium, e.g. Porziņģis) skip the Dec-15 FA freeze.
      restriction: EXTENSION_DEALS.has(normName(c.playerName))
        ? extensionRestriction(prior, rows[0]!.salary, s.years)
        : FA_RESTRICTION,
      tradeKickerPct: FA_OVERRIDES[normName(c.playerName)]?.tradeKickerPct ?? c.tradeKickerPct,
      signedAsFreeAgent: !EXTENSION_DEALS.has(normName(c.playerName)),
    };
  });
  return { contracts: out, signed };
}

/**
 * Free agents by option: a player who DECLINED his 2026-27 option (or whose
 * team declined a team option) becomes a free agent — strip the option year so
 * he shows up in the free-agent pool rather than as if under contract.
 */
function applyOptions(contracts: Contract[]): { contracts: Contract[]; freed: string[] } {
  const freed: string[] = [];
  const out = contracts.map((c) => {
    if (c.deadMoney) return c;
    const laterDeclined = OPTION_DECLINED_LATER.get(normName(c.playerName));
    if (laterDeclined && c.years.some((y) => y.leagueYear >= laterDeclined))
      c = { ...cloneContract(c), years: c.years.filter((y) => y.leagueYear < laterDeclined) };
    if (!OPTION_DECLINED.has(normName(c.playerName))) return c;
    freed.push(c.playerName);
    return {
      ...cloneContract(c),
      years: c.years.filter((y) => y.leagueYear !== YEAR),
    };
  });
  return { contracts: out, freed };
}

/**
 * Team options the feed says were EXERCISED for 2026-27 — "Detroit (DET)
 * exercised $2.41 million option for 2026-27". The scraped sheet omits a
 * non-guaranteed option year for some end-of-bench players (Tolu Smith,
 * Jamal Cain, Bouyea have no 2026-27 row at all) and still files Prosper
 * under Dallas, who waived him in August 2025; the exercising team is where
 * he is, and the option amount is his salary. A row the sheet already carries
 * on the exercising team is left alone — the sheet's figure is exact, the
 * feed's is rounded. Rows this creates are back-solved (rounded prose) and a
 * filed cap hit refines them.
 */
const OPTION_EXERCISED = (() => {
  const out = new Map<string, { team: string; amount: number }>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Option") continue;
    const m = t.detail.match(/^[A-Za-z .'&-]+?\(([A-Za-z]{2,4})\) exercised \$([\d.]+)\s*million option for 2026-27/i);
    if (!m) continue;
    const k = normName(t.player);
    if (!out.has(k)) out.set(k, { team: stdTeam(m[1]!), amount: Math.round(Number(m[2]) * 1_000_000) });
  }
  return out;
})();
function applyExercisedOptions(contracts: Contract[]): Contract[] {
  return contracts.map((c) => {
    if (c.deadMoney) return c;
    const o = OPTION_EXERCISED.get(normName(c.playerName));
    if (!o || !VALID_TEAMS.has(o.team)) return c;
    const cur = c.years.find((y) => y.leagueYear === YEAR);
    if (cur && c.teamId === o.team) return c;
    BACK_SOLVED.add(c.playerId);
    const years = cur
      ? c.years.map((y) => (y.leagueYear === YEAR ? { ...y, salary: o.amount } : y))
      : [...c.years, { leagueYear: YEAR, salary: o.amount, guarantee: "non_guaranteed" as const }];
    return { ...cloneContract(c), teamId: o.team, years };
  });
}

/** "Claimed off waivers by Portland (POR)": the claiming team takes the
 * contract as it stands — Micah Potter's exercised, non-guaranteed $2.8M
 * option went from Indiana's waiver to Portland's roster on Jul 10, and the
 * sheet had him as nothing at all. */
const WAIVER_CLAIMS = (() => {
  const out = new Map<string, { team: string; date: string }>();
  for (const t of TRANSACTIONS) {
    const m = t.detail.match(/Claimed off waivers by [^(]*\(([A-Za-z]{2,4})\)/i);
    if (!m) continue;
    const k = normName(t.player);
    if (!out.has(k)) out.set(k, { team: stdTeam(m[1]!), date: feedIso(t.date) });
  }
  return out;
})();
function applyWaiverClaims(contracts: Contract[]): Contract[] {
  return contracts.map((c) => {
    if (c.deadMoney) return c;
    const w = WAIVER_CLAIMS.get(normName(c.playerName));
    if (!w || !VALID_TEAMS.has(w.team) || c.teamId === w.team) return c;
    return { ...cloneContract(c), teamId: w.team, restriction: undefined };
  });
}

const RETIRED = new Set(RETIRED_2026.map(normName));
const MIDSEASON_WAIVED = new Set(WAIVED_2025_26.map(normName));

/** The newest waive/termination on each player's record. */
const LAST_RELEASE = (() => {
  const out = new Map<string, string>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Release" && !/contract was terminated/i.test(t.detail)) continue;
    const k = normName(t.player);
    const d = feedIso(t.date);
    if (d && (!out.has(k) || d > out.get(k)!)) out.set(k, d);
  }
  return out;
})();

// Waived / terminated contracts: the player comes off the roster but any
// guaranteed money stays on the books as dead money. Skip anyone the feed
// later signs or trades — those passes own their current state.
//
// LATER is the whole word, and it used to be missing. Any signing or trade on a
// player's record, at any date, exempted him from his own waive — so a player
// TRADED and then CUT was never cut. Mouhamadou Gueye went Chicago → Charlotte
// on Jul 10 and was waived on Jul 30, and the July trade kept him on Charlotte's
// roster at $2.41M for a month afterwards. Only a move dated on or after the
// waive means the feed has moved on; same-day is treated as later because
// applyReleases runs last and would otherwise clobber a waive-and-re-sign.
//
// And not every later signing is a claim on the money. A two-way and a camp
// invite (Exhibit 9 or 10) carry no cap salary, so they cannot be where a
// waived player's GUARANTEED money went — the old team still owes it. Konchar's
// Sep 16 Exhibit 9 with the Knicks and Whitmore's Sep 18 Denver two-way each
// exempted a stretched player from his own stretch, and Minnesota and
// Cleveland lost $2,055,000 and $1,819,437 a season of dead money.
/**
 * Does this row claim a waived player's contract or salary? A standard
 * signing or a trade does; a two-way or a camp invite (Exhibit 9/10) carries
 * no cap salary and does not. A team option EXERCISED on him does — Prosper
 * was waived by Dallas in Aug 2025 (his $1,002,360 stays on their books),
 * signed in Memphis in March, and Memphis exercised his 2026-27 option on Jun
 * 29, the only 2026 row that says where he is. So does a waiver claim: the
 * claiming team takes the contract as it stands (Micah Potter, Portland).
 */
export function claimsWaivedPlayer(t: Transaction): boolean {
  if (t.type === "Trade") return true;
  if (t.type === "Option") return /\) exercised \$[\d.]+\s*million option for 2026-27/i.test(t.detail);
  if (/Claimed off waivers by/i.test(t.detail)) return true;
  if (t.type !== "Signing" && t.type !== "Re-sign") return false;
  return !/two-way contract/i.test(t.detail) && !isCampDeal(t.detail);
}
const ACTIVE_LATER = new Set(
  TRANSACTIONS.filter((t) => {
    if (!claimsWaivedPlayer(t)) return false;
    const waived = LAST_RELEASE.get(normName(t.player));
    return waived == null || feedIso(t.date) >= waived;
  }).map((t) => normName(t.player)),
);
/** Has a contract claimed him on or after this day? */
const SIGNED_SINCE = (k: string, day: string): boolean => (LAST_CLAIM.get(k) ?? "") >= day;
const LAST_CLAIM = (() => {
  const out = new Map<string, string>();
  for (const t of TRANSACTIONS) {
    if (!claimsWaivedPlayer(t)) continue;
    const k = normName(t.player);
    const d = feedIso(t.date);
    if (d && d > (out.get(k) ?? "")) out.set(k, d);
  }
  return out;
})();
const RELEASED = new Set(
  TRANSACTIONS.filter(
    (t) => (t.type === "Release" || /contract was terminated/i.test(t.detail)) && !ACTIVE_LATER.has(normName(t.player)),
  ).map((t) => normName(t.player)),
);
// Waives the feed says were STRETCHED — "Waived by … via Stretch Provision".
// Spotrac writes the phrase onto the original waive row when the team later
// elects the stretch (DeRozan's Jul 6 row gained it in late August), so the
// flag is read from the prose rather than curated per player. The guaranteed
// amount still comes from RELEASE_TERMS where the prose does not state it.
//
// Kept by team as well as by player. DeMar DeRozan was waived twice this
// league year: by Sacramento in July, $10 million guaranteed and stretched,
// and by Denver on Dec 28 in a buyout. Read by name alone, the second waive
// took the first one's terms, put a third of $10 million on Denver's books and
// dropped Sacramento's charge.
interface ReleaseFacts {
  team: string;
  /** The newest day that team let him go. */
  date: string;
  stretched: boolean;
  /** What its row says it leaves behind. */
  stated?: number;
  /** He gave back money to be let go ("via Buyout"). */
  buyout: boolean;
}
const RELEASES_OF = (() => {
  const out = new Map<string, ReleaseFacts[]>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Release" && !/contract was terminated/i.test(t.detail)) continue;
    const m = t.detail.match(/(?:Waived|Released) by [^(]*\(([A-Za-z]{2,4})\)/i);
    const team = m ? stdTeam(m[1]!) : "";
    const k = normName(t.player);
    const list = out.get(k) ?? [];
    let r = list.find((x) => x.team === team);
    if (!r) list.push((r = { team, date: feedIso(t.date), stretched: false, buyout: false }));
    r.stretched ||= /via Stretch Provision/i.test(t.detail);
    r.buyout ||= /via Buyout/i.test(t.detail);
    const amount = t.detail.match(/leaves behind \$([\d.]+)\s*million in dead cap/i);
    if (amount && r.stated == null) r.stated = Math.round(Number(amount[1]) * 1_000_000);
    out.set(k, list);
  }
  return out;
})();
export const releasesOf = (k: string): readonly ReleaseFacts[] => RELEASES_OF.get(k) ?? [];
/** How `team` let this player go. When only one team has, that one, whatever
 * code the sheet has for it. */
function releaseBy(k: string, team: string): ReleaseFacts | undefined {
  const list = RELEASES_OF.get(k) ?? [];
  return list.find((r) => r.team === team) ?? (list.length === 1 ? list[0] : undefined);
}
// Real guarantee terms for waives the feed prose doesn't carry (web-verified;
// salaryForYear is guarantee-blind, so without these a plain waive charges the
// full listed salary — DeRozan's $25.74M when only $10M is guaranteed).
const RELEASE_TERMS: Record<string, { team: string; guaranteed: number }> = {
  // ESPN/Bobby Marks: $10M of $25.74M guaranteed. STRETCHED at the Aug 31
  // deadline (Hoops Rumors, Aug 28: $3.33M in each of the next three seasons,
  // which takes Sacramento under the tax line); the feed row now says so.
  "demar derozan": { team: "SAC", guaranteed: 10_000_000 },
  // Star Tribune: non-guaranteed $2.41M — pre-staged for the expected MIN waive.
  "mouhamadou gueye": { team: "CHA", guaranteed: 0 },
  // Jul 8 2026 waive by DEN — only $2M of his $10.4M was guaranteed. STRETCHED
  // at the deadline (Hoops Rumors, Aug 27: $667K a year for three seasons, a
  // $1.33M cut to 2026-27 team salary); the feed row now says so.
  "jonas valanciunas": { team: "DEN", guaranteed: 2_000_000 },
  // Hoops Rumors Jul 8 2026: IND exercised his option Jun 29 but the $2.8M
  // stayed NON-guaranteed, and the Jul 8 waive means "none of Potter's salary
  // will remain on Indiana's books" — zero dead money. (Charging the full
  // $2.8M put IND over its own Oubre NT-MLE first-apron hard cap.)
  "micah potter": { team: "IND", guaranteed: 0 },
};

/**
 * The seasons that aren't fully guaranteed (guarantees.json), by player and
 * season. A mark says how much is guaranteed and when the rest will be; what a
 * waive costs or a trade counts on a given day is worked out from it
 * (`securedSalary`, `outgoingTradeSalary` in the engine).
 */
const GUARANTEE_OF = new Map(GUARANTEES.map((g) => [`${normName(g.player)}|${g.season}`, g]));

/** What a one-year veteran minimum pays him, when the season on the sheet is
 * the two-year figure it counts at (Art. VII §3(f)): his own scale, for the
 * days it covers. */
function ownScalePay(c: Contract, y: ContractYear): number | undefined {
  if (y.leagueYear !== YEAR || c.years.some((x) => x.leagueYear > YEAR)) return undefined;
  const own = C.minimumSalaries[Math.min(experienceOf(c.playerId), 10)] ?? 0;
  const share = (c.paidDays ?? SEASON_DAYS) / SEASON_DAYS;
  if (own <= C.minimumSalaries[2]! || Math.abs(y.salary - C.minimumSalaries[2]! * share) > 1) return undefined;
  return Math.round(own * share);
}

function markGuarantees(contracts: Contract[]): Contract[] {
  return contracts.map((c) => {
    if (c.deadMoney || c.twoWay) return c;
    const k = normName(c.playerName);
    const years = c.years.map((y) => {
      const g = GUARANTEE_OF.get(`${k}|${y.leagueYear}`);
      if (!g && y.guarantee !== "non_guaranteed") return y;
      const pays = g?.pays ?? ownScalePay(c, y);
      return {
        ...y,
        ...(g ? { guaranteed: g.guaranteed, ...(g.fullOn ? { fullOn: g.fullOn } : {}) } : {}),
        ...(g && !isOption(y) ? { guarantee: g.guaranteed > 0 ? ("partial" as const) : ("non_guaranteed" as const) } : {}),
        ...(pays ? { pays } : {}),
      };
    });
    return { ...c, years };
  });
}

/** A stretch elected in July or August: the guaranteed remainder spread over
 * twice the seasons left plus one (Art. VII §7(d)(6)(i)(B)). `remaining` is
 * the count of seasons the charge would otherwise have covered. Whitmore's
 * one year of $5,458,310 becomes three of $1,819,437; Konchar's $6,165,000
 * becomes $2,055,000 — Marks' numbers. */
function stretchedYears(guaranteed: number, remaining: number) {
  return spreadYears({ ...stretchProvision(guaranteed, remaining || 1, C), from: YEAR });
}
const spreadYears = (s: Pick<Stretch, "from" | "years" | "perYear">): ContractYear[] =>
  Array.from({ length: s.years }, (_, k) => ({
    leagueYear: seasonFrom(Number(s.from.slice(0, 4)) + k),
    salary: Math.round(s.perYear),
    guarantee: "full" as const,
  }));

/** The guaranteed remainder a waive's own prose states — "Waived by X (X) -
 * leaves behind $8 million in dead cap". The curated RELEASE_TERMS above still
 * win where both exist; this is what lets a waive filed with its guarantee
 * (the admin desk writes them this way) book the right dead money without a
 * code change. */
const statedRelease = (k: string, team: string): number | undefined => releaseBy(k, team)?.stated;

/**
 * What each released player's contract paid this season before it was
 * terminated, and who released him. The dead-money row keeps only what he is
 * still owed, and one rule turns on the salary he had: a team that signs,
 * during the season, a player released that season from more than the
 * mid-level amount is capped at the first apron (Art. VII §2(e)(4), row D).
 */
const TERMINATED = new Map<string, { playerId: string; playerName: string; team: string; salary: number }>();
const noteTermination = (c: Contract, team: string, salary: number) =>
  TERMINATED.set(normName(c.playerName), { playerId: c.playerId, playerName: c.playerName, team, salary });

/** Each released player's contract as it stood when he was let go, by player
 * and team. A replay of a day before the release puts this back. The base
 * sheet's row is last season's team and salary: it put DeRozan's $25,740,000
 * from Sacramento on Denver for the Dec 16 Gordon trade. */
const WHEN_RELEASED = new Map<string, Contract>();
export const contractWhenReleased = (k: string, team: string): Contract | undefined => WHEN_RELEASED.get(`${k}|${team}`);

function applyReleases(contracts: Contract[]): Contract[] {
  return contracts.map((c) => {
    const k = normName(c.playerName);
    if (c.deadMoney || !RELEASED.has(k) || salaryForYear(c, YEAR) === 0) return c;
    noteTermination(c, c.teamId, salaryForYear(c, YEAR));
    WHEN_RELEASED.set(`${k}|${c.teamId}`, cloneContract(c));
    const dead = cloneContract(c);
    dead.deadMoney = true;
    const how = releaseBy(k, c.teamId);
    const stated = how?.stated;
    const curated = RELEASE_TERMS[k]?.team === c.teamId ? RELEASE_TERMS[k] : undefined;
    const terms = curated ?? (stated != null ? { guaranteed: stated } : undefined);
    const stretched = !!how?.stretched;
    // What each season owed him the day he was let go: all of it, or the part
    // that was guaranteed, or for this season what he had earned if that was
    // more. A team option goes with the contract and owes nothing. A
    // non-guaranteed season nobody had played owes nothing either: Banton,
    // Malachi Smith, Davison and Dalen Terry each had a team option exercised
    // on Jun 29 and were cut inside six weeks, and no public page carries a
    // cent of them.
    const released = how?.date || (LAST_RELEASE.get(k) ?? "");
    const onSheet = dead.years.filter((y) => y.leagueYear >= YEAR);
    const remaining = onSheet
      .filter((y) => y.guarantee !== "team_option")
      .map(({ guaranteed: _g, fullOn: _f, pays: _p, ...y }, i, all) => ({
        ...y,
        salary: securedSalary(dead, onSheet.find((x) => x.leagueYear === all[i]!.leagueYear)!, released, CALENDAR, WAIVER_DAYS),
        guarantee: "full" as const,
      }));
    // Guaranteed total: the curated figure where one exists, else every
    // season's. A stated amount (Kam Jones's half) wins.
    const guaranteed = terms ? terms.guaranteed : remaining.reduce((s, y) => s + y.salary, 0);
    // Stretched since Sept. 1: this season stays as it was, and the seasons
    // after it are spread (§7(d)(6)(i)(A)). A stated total fills them in order.
    let left = guaranteed;
    const owed = remaining.map((y) => {
      const salary = Math.min(y.salary, left);
      left -= salary;
      return { leagueYear: y.leagueYear, salary, guarantee: "full" as const };
    });
    const later = stretched && released > CALENDAR.stretchDeadline ? stretchOn(released, owed, remaining.length, CALENDAR, C) : null;
    if (later) {
      dead.years = [...owed.filter((y) => y.leagueYear === YEAR), ...spreadYears(later)];
    } else if (stretched && guaranteed > 0) {
      dead.years = stretchedYears(guaranteed, remaining.length);
    } else if (terms) {
      dead.years = terms.guaranteed > 0
        ? [{ leagueYear: YEAR, salary: terms.guaranteed, guarantee: "full" as const }]
        : [];
    } else if (guaranteed !== onSheet.reduce((s, y) => s + y.salary, 0)) {
      dead.years = remaining.filter((y) => y.salary > 0);
    }
    return dead;
  });
}

// A waive whose prose states the dead cap ("leaves behind $8 million in dead
// cap") for a player who LATER re-signed: ACTIVE_LATER keeps his row alive for
// the new deal, so the old contract's charge needs its own row — the Jonathan
// Isaac case ($8M on ORL next to his new minimum). It keeps that row when the
// new deal ends too: DeRozan's $3,333,333 stays on Sacramento after Denver
// lets him go.
const STATED_DEAD_CAP: Contract[] = (() => {
  const out: Contract[] = [];
  const seen = new Set<string>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Release" && !/contract was terminated/i.test(t.detail)) continue;
    const k = normName(t.player);
    const amtM = t.detail.match(/leaves behind \$([\d.]+)\s*million in dead cap/i);
    const teamM = t.detail.match(/(?:Waived|Released) by [^(]*\(([A-Za-z]{2,4})\)/i);
    if (!amtM || !teamM) continue;
    const team = stdTeam(teamM[1]!);
    if (!VALID_TEAMS.has(team) || seen.has(`${k}|${team}`) || !SIGNED_SINCE(k, feedIso(t.date))) continue;
    seen.add(`${k}|${team}`);
    const amount = Math.round(Number(amtM[1]) * 1_000_000);
    // A stated one-season charge the team then stretched (DeRozan's $10M on
    // Sacramento, now $3,333,333 over three) — the stretch flag lives on the
    // feed's own row for the waive, the amount on the curated one.
    const years = releaseBy(k, team)?.stretched
      ? stretchedYears(amount, 1)
      : [{ leagueYear: YEAR, salary: amount, guarantee: "full" as const }];
    out.push({
      playerId: `${k.replace(/\s+/g, "-")}-deadcap`,
      playerName: t.player,
      teamId: team,
      deadMoney: true,
      years,
    } as Contract);
  }
  return out;
})();
// Announced retirements leave the league entirely — no roster spot, no hold.
// Curated stubs join the sheet ONLY while the scrape lacks the player — a
// future sheet row under any id supersedes its stub by name.
const sheetNames = new Set(base.contracts.map((c) => normName(c.playerName)));
const extraStubs = EXTRA_CONTRACTS.filter((x) => !sheetNames.has(normName(x.playerName))) as unknown as Contract[];
// Returning veterans (retired/overseas) are deliberately re-added AFTER the
// retired filter — their expiring stub makes them signable minimum free agents.
const returningStubs = (RETURNING_FA_CONTRACTS as unknown as Contract[]).filter(
  (x) => !sheetNames.has(normName(x.playerName)),
);
const activeRaw = [
  ...[...base.contracts, ...extraStubs].filter((c) => !RETIRED.has(normName(c.playerName))),
  ...returningStubs,
];
const deduped = dedupe(activeRaw);
/* ------------------------------ IN-SEASON DEALS ------------------------------ */
// Three contract shapes the offseason never produced and the regular season
// produces weekly. Each is the newest word on the player. A later waive
// (LAST_RELEASE) ends the deal but not what it cost: the days he was paid for
// stay on the books, and each shape knows how many those are.

/** Regular-season days, opening night (Oct 20) through Apr 11. A 10-day pays
 * the Minimum Player Salary (Art. II §9(b)) by the day: 10/174ths of it. */
const SEASON_DAYS = regularSeasonDays(CALENDAR);
/** The same count, for copy that names it. */
export const SEASON_LENGTH = SEASON_DAYS;
export const isoPlusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Days of the regular season a contract signed on `iso` is paid for, the
 * signing day included: 174 on opening night, 159 on Nov. 4. */
const seasonDaysFrom = (iso: string) => seasonDaysLeft(iso, CALENDAR);
/** A waived player clears waivers 48 hours later and is paid through them. */

/** "Signed a 10-day contract with LA Clippers (LAC) via Hardship Provision" —
 * newest signing row per player. Blake Wesley's Oct 29 hardship deal is the
 * first; read off the signed-FA page, he had been booked at his camp deal's
 * full-season $2.45M. */
const TEN_DAY = (() => {
  const out = new Map<string, { team: string; date: string }>();
  const decided = new Set<string>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Signing" && t.type !== "Re-sign") continue;
    const k = normName(t.player);
    if (decided.has(k)) continue;
    decided.add(k);
    const m = t.detail.match(/10-day contract with [^(]*\(([A-Za-z]{2,4})\)/i);
    const date = feedIso(t.date);
    if (m && date) out.set(k, { team: stdTeam(m[1]!), date });
  }
  return out;
})();

/** 10-day contracts that ran out before the player signed somewhere else. The
 * map above holds each player's newest signing, so when Indiana signed Blake
 * Wesley on Dec. 19 his October ten days fell off the Clippers' books. The
 * team that signed a 10-day paid for ten days whatever he does next. */
const PAST_TEN_DAYS = (() => {
  const out = new Map<string, { team: string; date: string }[]>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Signing" && t.type !== "Re-sign") continue;
    const m = t.detail.match(/10-day contract with [^(]*\(([A-Za-z]{2,4})\)/i);
    const date = feedIso(t.date);
    const k = normName(t.player);
    if (!m || !date || date < CALENDAR.openingNight || TEN_DAY.get(k)?.date === date) continue;
    out.set(k, [...(out.get(k) ?? []), { team: stdTeam(m[1]!), date }]);
  }
  return out;
})();

/** "New York Knicks (NYK) converted Exhibit 9 contract to Standard contract":
 * a camp invite who made the team. The camp row kept him off the sheet
 * (CAMP_INVITES); the conversion is what puts him on it, at his minimum,
 * non-guaranteed until the Jan 10 league-wide guarantee date — Hoops Rumors
 * on Tony Bradley's Utah deal (Oct 17). James Wiseman's was the other. */
const CONVERTED_TO_STANDARD = (() => {
  const out = new Map<string, { team: string; date: string }>();
  for (const t of TRANSACTIONS) {
    const m = t.detail.match(/\(([A-Za-z]{2,4})\) converted (?:an? )?Exhibit (?:9|10) contract to (?:a )?Standard contract/i);
    if (!m) continue;
    const k = normName(t.player);
    const date = feedIso(t.date);
    if (!date || out.has(k)) continue;
    out.set(k, { team: stdTeam(m[1]!), date });
  }
  return out;
})();

/** "Signed a 2 year Rest-of-Season contract with Oklahoma City Thunder (OKC)":
 * a minimum deal signed after opening night, paid by the day for what is left
 * of the season. Dalen Terry's Nov. 4 deal is the first. The row gives the
 * term and nothing else, so the salary is his Minimum Player Salary prorated
 * (Art. I §1(kk)(ii); Art. II §10), which is what a rest-of-season deal at the
 * minimum is. A row with no term ("Signed a Rest-of-Season contract with
 * Sacramento Kings (SAC)", Mason Plumlee, Nov. 11) is this season only. The
 * pattern used to require the number, so Plumlee and Orlando Robinson signed
 * and neither was on a roster. */
const REST_OF_SEASON = (() => {
  const out = new Map<string, { team: string; date: string; years: number }>();
  const decided = new Set<string>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Signing" && t.type !== "Re-sign") continue;
    const k = normName(t.player);
    if (decided.has(k)) continue;
    decided.add(k);
    const m = t.detail.match(/(?:(\d+) year )?Rest-of-Season contract with [^(]*\(([A-Za-z]{2,4})\)/i);
    const date = feedIso(t.date);
    if (m && date) out.set(k, { team: stdTeam(m[2]!), date, years: Number(m[1] ?? 1) });
  }
  return out;
})();

/**
 * What a one-year minimum leaves on the books when the player is waived
 * before it is guaranteed: what he was paid, at his own scale.
 *
 * On the roster, a veteran's one-year minimum counts at the two-year figure,
 * because the league pays the rest: his Salary is "the portion of such
 * Minimum Player Salary that is not reimbursed" (Art. VII §3(f)), and the
 * fund reimburses "the Compensation paid ... less ... the Minimum Player
 * Salary for a player with two (2) Years of Service" (Art. IV §6(h)). A
 * player waived after a few weeks has been paid less than the two-year
 * figure, so nothing is reimbursed and all of what he was paid counts.
 *
 * Sacramento waived Mason Plumlee on Dec. 7, 2026, 29 days into a
 * rest-of-season minimum: 29 days of his ten-year $3,876,529 is $646,088,
 * not the $408,237 that 29 days of $2,449,421 would be. Tony Bradley's 44
 * days in Utah are $886,741, not $619,394. Spotrac carries both figures. The
 * charge stops at what the contract counted for, where the reimbursement
 * begins.
 */
function waivedOneYearMinimum(ownMin: number, countedAt: number, daysPaid: number): number {
  return Math.min(Math.round((ownMin / SEASON_DAYS) * daysPaid), countedAt);
}

/** What a team paid a player for a 10-day that has run out, as dead money. */
function pastTenDays(contracts: Contract[]): Contract[] {
  const seen = new Set<string>();
  return contracts.flatMap((c) => {
    const k = normName(c.playerName);
    if (c.deadMoney || seen.has(k)) return [];
    seen.add(k);
    const yearsOfService = experienceOf(c.playerId);
    const ownMin = C.minimumSalaries[Math.min(yearsOfService, 10)] ?? C.minimumSalaries[10]!;
    return (PAST_TEN_DAYS.get(k) ?? [])
      .filter((d) => VALID_TEAMS.has(d.team))
      .map((d) => ({
        playerId: `${c.playerId}::10day-${d.date}`,
        playerName: c.playerName,
        teamId: d.team,
        years: [{ leagueYear: YEAR, salary: Math.round((deemedMinSalary(c.playerId, ownMin, 1) / SEASON_DAYS) * 10), guarantee: "full" as const }],
        paidDays: 10,
        signedUsing: "10-Day",
        deadMoney: true,
        signedAsFreeAgent: true,
        yearsOfService,
      }));
  });
}

function applyInSeasonDeals(contracts: Contract[]): Contract[] {
  return [...contracts.map(inSeasonDeal), ...pastTenDays(contracts)];
}

function inSeasonDeal(c: Contract): Contract {
  if (c.deadMoney) return c;
  const k = normName(c.playerName);
  const cut = LAST_RELEASE.get(k);
  const ownMin = C.minimumSalaries[Math.min(experienceOf(c.playerId), 10)] ?? C.minimumSalaries[10]!;
  const past = c.years.filter((y) => y.leagueYear < YEAR);
  const ten = TEN_DAY.get(k);
  if (ten && VALID_TEAMS.has(ten.team)) {
    // Cap hit: the §3(f) deemed figure where it applies (a 3+ YOS vet on a
    // one-year minimum counts at the 2-YOS scale — Spotrac's $14,077 a day
    // for Wesley is $2,449,421 / 174), prorated. The whole 10 days are
    // guaranteed, so the charge is all ten even on day one; Spotrac prints
    // the days accrued so far. Once the ten days run out, or he is waived
    // inside them, he is off the roster and what he was paid stays on the
    // books. (A waive used to hand him back to the row he had before the
    // 10-day, and the waive then charged that stale contract in full.)
    const capDaily = deemedMinSalary(c.playerId, ownMin, 1) / SEASON_DAYS;
    const expires = isoPlusDays(ten.date, 9);
    const over = expires < DATA_AS_OF || (!!cut && cut > ten.date);
    return {
      ...cloneContract(c),
      teamId: ten.team,
      years: [...past, { leagueYear: YEAR, salary: Math.round(capDaily * 10), guarantee: "full" as const }],
      // Ten days of the season: what the apron addback for a 0/1-YOS free
      // agent is measured against (Art. I §1(kk)(iii)).
      paidDays: 10,
      signedUsing: "10-Day",
      restriction: `10-day contract, expires ${expires}`,
      deadMoney: over ? true : undefined,
      signedAsFreeAgent: true,
    };
  }
  const ros = REST_OF_SEASON.get(k);
  if (ros && VALID_TEAMS.has(ros.team)) {
    // One season counts at the §3(f) deemed figure like any one-year
    // minimum; two or more count at his own scale. Terry (4 YOS, two years):
    // $2,625,627 × 159/174 = $2,399,280, the hit Spotrac carried.
    const daily = (ros.years === 1 ? deemedMinSalary(c.playerId, ownMin, 1) : ownMin) / SEASON_DAYS;
    const paidDays = seasonDaysFrom(ros.date);
    if (cut && cut > ros.date) {
      // Waived before the Jan. 10 guarantee date, a rest-of-season minimum
      // is non-guaranteed unless reporting says otherwise (Terry's was:
      // HoopsHype, Nov. 4), so he is owed the days he was on the roster plus
      // the two on waivers. Signed Nov. 4, waived Nov. 8: seven days,
      // $105,629, which is Spotrac's dead-cap row to the dollar. A one-year
      // deal pays those days at his own scale (waivedOneYearMinimum). A
      // waive row that states its own dead cap wins.
      const served = Math.min(paidDays, Math.round(daysBetween(ros.date, cut)) + 1 + WAIVER_DAYS);
      const owed =
        statedRelease(k, ros.team) ?? (ros.years === 1 ? waivedOneYearMinimum(ownMin, Math.round(daily * paidDays), served) : Math.round(daily * served));
      noteTermination(c, ros.team, Math.round(daily * paidDays));
      return {
        ...cloneContract(c),
        teamId: ros.team,
        years: [...past, ...(owed > 0 ? [{ leagueYear: YEAR, salary: owed, guarantee: "full" as const }] : [])],
        // The days he was paid for: a terminated contract's addback is
        // "reduced pro rata to reflect the player's post-termination
        // Salary" (Art. VII §2(d)(1)(i)(F)).
        paidDays: served,
        signedUsing: "Rest of season",
        restriction: undefined,
        deadMoney: true,
        signedAsFreeAgent: true,
      };
    }
    // Later seasons are the minimum scale's for a contract signed this season.
    const future = Array.from({ length: Math.max(0, ros.years - 1) }, (_, i) => {
      const leagueYear = `${2027 + i}-${String(28 + i).padStart(2, "0")}`;
      return { leagueYear, salary: scaleMinimum(experienceOf(c.playerId), 1 + i), guarantee: "non_guaranteed" as const };
    });
    return {
      ...cloneContract(c),
      teamId: ros.team,
      years: [...past, { leagueYear: YEAR, salary: Math.round(daily * paidDays), guarantee: "non_guaranteed" as const }, ...future],
      paidDays,
      signedUsing: "Rest of season",
      restriction: FA_RESTRICTION,
      signedAsFreeAgent: true,
    };
  }
  const conv = CONVERTED_TO_STANDARD.get(k);
  if (conv && cut && cut > conv.date && cut >= CALENDAR.openingNight && VALID_TEAMS.has(conv.team)) {
    // A converted camp deal waived once the season is on. It was not
    // guaranteed, so he is owed the days from opening night (or the
    // conversion, if later) through the two on waivers. Utah converted
    // Tony Bradley on Oct. 19 and waived him on Nov. 30: 44 days at his
    // own eight-year minimum, $886,741 (waivedOneYearMinimum says why it
    // is his own scale). Before this he fell through to the contract he
    // had the season before and Utah was charged nothing.
    const start = conv.date > CALENDAR.openingNight ? conv.date : CALENDAR.openingNight;
    const deemed = deemedMinSalary(c.playerId, ownMin, 1);
    const served = Math.min(seasonDaysFrom(start), Math.round(daysBetween(start, cut)) + 1 + WAIVER_DAYS);
    const owed = statedRelease(k, conv.team) ?? waivedOneYearMinimum(ownMin, deemed, served);
    noteTermination(c, conv.team, deemed);
    return {
      ...cloneContract(c),
      teamId: conv.team,
      years: [...past, ...(owed > 0 ? [{ leagueYear: YEAR, salary: owed, guarantee: "full" as const }] : [])],
      paidDays: served,
      restriction: undefined,
      deadMoney: true,
      signedAsFreeAgent: true,
    };
  }
  if (conv && !(cut && cut > conv.date) && VALID_TEAMS.has(conv.team)) {
    const cur = c.years.find((y) => y.leagueYear === YEAR);
    if (cur && cur.salary > 0 && c.teamId === conv.team) return c; // a priced deal already booked
    return {
      ...cloneContract(c),
      teamId: conv.team,
      years: [...past, { leagueYear: YEAR, salary: deemedMinSalary(c.playerId, ownMin, 1), guarantee: "non_guaranteed" as const }],
      restriction: FA_RESTRICTION,
      signedAsFreeAgent: true,
    };
  }
  return c;
}

type OptionKind = "player_option" | "team_option" | "mutual_option";
export const isOption = (y: Pick<ContractYear, "guarantee">) => /_option$/.test(y.guarantee);
/**
 * The option on a deal signed since July: "… contract with Miami (MIA) -
 * includes 2027-28 Player Option". The deal's seasons are built from its term
 * and total, which say nothing about one. Where the row leaves an option out,
 * or has the wrong holder, fa-overrides.json names it with the source.
 */
const SIGNED_OPTION = (() => {
  const kinds: Record<string, OptionKind> = { player: "player_option", club: "team_option", team: "team_option", mutual: "mutual_option" };
  const out = new Map<string, { season: string; kind: OptionKind }>();
  const seen = new Set<string>();
  for (const t of TRANSACTIONS) {
    if (t.type !== "Signing" && t.type !== "Re-sign") continue;
    const k = normName(t.player);
    if (seen.has(k)) continue; // newest first: an older deal's option is gone
    seen.add(k);
    const m = t.detail.match(/includes (\d{4}-\d{2}) (Player|Club|Team|Mutual) Option/i);
    if (m) out.set(k, { season: m[1]!, kind: kinds[m[2]!.toLowerCase()]! });
  }
  return out;
})();
/** An option is on the last season of a contract (Art. XII §1), so a row whose
 * season isn't the last one on the sheet is about another deal. One the sheet
 * already carries is left as it is written there. */
function applySignedOptions(contracts: Contract[]): Contract[] {
  return contracts.map((c) => {
    if (c.deadMoney) return c;
    const k = normName(c.playerName);
    const last = c.years.reduce((mx, y) => (y.leagueYear > mx ? y.leagueYear : mx), "");
    const filed = FA_OVERRIDES[k];
    const row = SIGNED_OPTION.get(k);
    const kind = filed?.option ?? (row?.season === last ? row.kind : undefined);
    if (last <= YEAR || (!kind && filed?.optionGuaranteed == null)) return c;
    return {
      ...c,
      years: c.years.map((y) =>
        y.leagueYear === last && !(isOption(y) && !filed?.option)
          ? { ...y, guarantee: kind ?? y.guarantee, ...(filed?.optionGuaranteed != null ? { guaranteed: filed.optionGuaranteed } : {}) }
          : y,
      ),
    };
  });
}

// Options first (a declined option makes a player a FA), then trades, then the
// offseason's signings restore/re-sign anyone who agreed to a new deal.
const afterOptions = applyOptions(deduped);
const afterTrades = applyTrades(applyExercisedOptions(afterOptions.contracts));
const afterClaims = applyWaiverClaims(afterTrades.contracts);
const afterSignings = applySignings(afterClaims);
// The structured signed-FA feed is authoritative for the newest deals — apply
// it last so it corrects team/salary from the looser transactions-prose pass.
const afterSignedFA = applySignedFA(afterSignings.contracts);
const afterReleases = applyReleases(markGuarantees(applySignedOptions(applyInSeasonDeals(afterSignedFA.contracts))));
const existingIds = new Set(afterReleases.map((c) => c.playerId));
// Real reported rookie-scale terms (e.g. "Signed a 4 year $66.91 million Rookie
// Scale contract") supersede our estimated scale numbers.
// A second-rounder's deal via the second-round exception is reported the
// same way ("4 year $9.26 million … via 2nd-round exception"), but it is not
// shaped the same way: the first year is the rookie minimum and the money
// sits behind it. Every $9.26M deal in the feed is the same contract —
// $9,264,648 with $1,357,763 guaranteed (Bradley, per Hoops Rumors) — and
// Spotrac's team figures moved by exactly $1,357,763 when Diop's and
// Bradley's were filed. Meleek Thomas at the uniform split was the $389 that
// separated Cleveland's sheet from Spotrac's for a month.
const ROOKIE_DEALS = new Map(
  TRANSACTIONS.filter(
    (t) => t.type === "Signing" && /Rookie Scale contract|via 2nd-round exception/i.test(t.detail),
  ).map((t) => {
    const yearsM = t.detail.match(/(\d+)\s*year/);
    const totalM = t.detail.match(/\$([\d.]+)\s*million/);
    const yrs = yearsM ? Number(yearsM[1]) : 4;
    const total = totalM ? Number(totalM[1]) * 1_000_000 : 0;
    return [normName(t.player), { yrs, total, secondRound: /2nd-round exception/i.test(t.detail) }] as const;
  }),
);
/** The minimum for a player with `yos` years of service in the season `k` years
 * after this one, on a contract signed this season (Art. I §1(jj)). */
export function scaleMinimum(yos: number, k: number): number {
  const row = C.minimumScale?.[Math.max(0, Math.min(yos, 10))] ?? [];
  return row[Math.min(k, row.length - 1)] ?? 0;
}

/** A second-round-exception deal's seasons. The exception sets them: after the
 * first (and, over four seasons, the second) each one is "the player's
 * applicable Minimum Player Salary", from the scale for the year he signed
 * (Art. VII §6(k)(2)-(3)). The first can be more than his minimum, up to that
 * of a player with one year of service, or two on the longer deal, so what a
 * bigger total leaves over goes there. A difference inside the feed's rounding
 * is not money. The last season is always a team option: the exception allows
 * "two (2) Seasons with an Option in favor of the Team for a third Season", or
 * three and a fourth (§6(k)(1)). */
export function secondRoundExceptionYears(total: number, yrs: number): ContractYear[] {
  const start = Number(YEAR.slice(0, 4));
  const scale = Array.from({ length: yrs }, (_, k) => scaleMinimum(0, k));
  const over = total - scale.reduce((s, x) => s + x, 0);
  if (over > FEED_ROUNDING) {
    const first = Math.min(over, scaleMinimum(yrs > 3 ? 2 : 1, 0) - scale[0]!);
    scale[0]! += first;
    if (yrs > 3) scale[1]! += Math.min(over - first, scaleMinimum(2, 1) - scale[1]!);
  }
  return scale.map((salary, k) => ({
    leagueYear: `${start + k}-${String((start + 1 + k) % 100).padStart(2, "0")}`,
    salary: Math.round(salary),
    guarantee: k > 0 && k === yrs - 1 ? ("team_option" as const) : ("full" as const),
  }));
}
// CBA Art. VII §8(d)(i): a drafted rookie who signs can't be traded for 30
// days — every 2026 draftee who SIGNED is inside that freeze in-sim.
//
// A FIRST-rounder is booked on sight: his rookie-scale amount is a required
// cap charge from draft night whether or not the contract is filed yet. A
// SECOND-rounder is not — he carries no automatic hold, and until he actually
// signs (standard deal, two-way, or Exhibit 10) his team owes nothing and he
// is draft rights, not salary. Booking every draftee alike put 11 unsigned
// second-rounders and $14,939,672 of salary onto ten teams' sheets that no
// public cap page carries, and Spotrac's GSW page is the clean check: Lajae
// Jones (#54) is absent there and was present here.
const SIGNED_ROOKIES = new Set<string>();
// …and a second-rounder whose deal is a TWO-WAY carries no cap salary at all.
// Bryce Hopkins (#49) signed a two-way with Denver on Aug 26 and was booked at
// the $1,358,152 rookie minimum for six days because any Signing row counted
// as "has a deal"; Spotrac's Denver page carries no salary for him.
// It caught thirteen more on the first run — Nick Martinelli, Jaron Pierre
// Jr., Tobi Lawal, Izaiyah Nelson and the rest of the second round's two-way
// class — each carried at $1,358,152 on the team that drafted him, none of
// them on that team's Spotrac page. The signing row also says which team the
// two-way is WITH, which for a traded pick is not the drafting team.
const TWO_WAY_ROOKIES = new Map<string, string>();
for (const t of TRANSACTIONS) {
  if (t.type !== "Signing" && t.type !== "Re-sign") continue;
  const k = normName(t.player);
  if (/two-way contract/i.test(t.detail)) {
    const teamM = t.detail.match(/with\s+[A-Za-z0-9 .'&-]+\(([A-Za-z]{2,4})\)/);
    const team = teamM ? stdTeam(teamM[1]!) : "";
    if (!SIGNED_ROOKIES.has(k) && !TWO_WAY_ROOKIES.has(k) && VALID_TEAMS.has(team)) TWO_WAY_ROOKIES.set(k, team);
  } else {
    SIGNED_ROOKIES.add(k);
    TWO_WAY_ROOKIES.delete(k); // a later standard deal supersedes (newest-first, so an earlier row)
  }
}
const rookieHasDeal = (r: { playerName: string; round?: number }) =>
  r.round !== 2 ||
  SIGNED_ROOKIES.has(normName(r.playerName)) ||
  TWO_WAY_ROOKIES.has(normName(r.playerName)) ||
  !!SIGNINGS[normName(r.playerName)];
const existingNames = new Set(afterReleases.filter((c) => !c.deadMoney).map((c) => normName(c.playerName)));
// Guard on BOTH id and name: the two scrapers use divergent fallback-id
// schemes, and an officially-filed rookie deal appearing on the contracts
// sheet under a different id must not create a second active row.
const rookieContracts = ROOKIES_2026.filter(
  (r) =>
    !existingIds.has(r.playerId) &&
    !existingNames.has(normName(r.playerName)) &&
    rookieHasDeal(r as unknown as { playerName: string; round?: number }),
).map(
  (r) => {
    // A first-rounder's four seasons are the rookie scale's, written out on
    // rookies-2026.json with the two team options at the end (Art. VIII §1(a)).
    // Splitting the reported total evenly is not that shape: the fourth season
    // jumps by a share set for each pick (26.1% for the first, 80.5% for the
    // last), so Dybantsa's 2028-29 read $17.5 million against $16,223,040.
    const firstRound = (r as unknown as { round?: number }).round === 1;
    const deal = firstRound ? undefined : ROOKIE_DEALS.get(normName(r.playerName));
    if (deal && deal.total > 0) {
      BACK_SOLVED.add(r.playerId);
      LAID_OUT.add(r.playerId);
    }
    const years =
      deal && deal.total > 0
        ? deal.secondRound
          ? secondRoundExceptionYears(deal.total, deal.yrs)
          : dealFromAav(Math.round(deal.total / deal.yrs), deal.yrs)
        : r.years;
    const twoWayTeam = TWO_WAY_ROOKIES.get(normName(r.playerName));
    if (twoWayTeam && !SIGNED_ROOKIES.has(normName(r.playerName)))
      return { ...r, teamId: twoWayTeam, years: [], signedUsing: "Two-Way", twoWay: true, restriction: undefined };
    return {
      ...r,
      years,
      restriction: "signed his rookie-scale contract (30-day trade freeze)",
    };
  },
);

// Draft-night trades move DRAFT RIGHTS — those players live in ROOKIES_2026,
// not the contracts sheet, so the veteran trade pass never saw them (the
// Cameron Carr report: drafted #24 by NYK, rights to LAL in a four-teamer).
const rookiesAfterTrades = applyTrades(rookieContracts);

// Audited-away dead-money charges: a deceased player wrongly on the books
// (Brandon Clarke), and stale/erroneous stretches that shouldn't count against
// a team in 2026-27 (see roster-corrections-2026.json).
const SUPPRESSED_DEAD = new Set(SUPPRESS_DEAD_CAP.map(normName));

// CBA Art. VII §3(f) safety net: a 1-year minimum contract for a 3+ YOS veteran
// counts against the cap at the TWO-year minimum (the league reimburses the
// team the difference), even though the player is PAID his full minimum. The
// feed-reconciliation passes (applyTransactions, applySignedFA) already deem
// the vet mins they see; this final pass guarantees the invariant for ANY
// 1-year vet min that lands on the working sheet — including one sourced
// straight from the contracts scrape that never flowed through a feed. It is
// idempotent: an already-deemed row sits on the 2-YOS floor, which is off the
// 3+ YOS scale, so deemedMinSalary returns it unchanged.
function deemVetMinimums(contracts: Contract[]): Contract[] {
  return contracts.map((c) => {
    if (c.deadMoney) return c;
    const fwd = c.years.filter((y) => y.leagueYear >= YEAR);
    if (fwd.length !== 1) return c;
    const yr = fwd[0]!;
    const deemed = deemedMinSalary(c.playerId, yr.salary, 1);
    if (deemed === yr.salary) return c;
    return {
      ...c,
      years: c.years.map((y) => (y.leagueYear === yr.leagueYear ? { ...y, salary: deemed } : y)),
    };
  });
}

/**
 * The feed sometimes STATES a player's 2026-27 salary outright — "Golden State
 * (GSW) fully guaranteed $20 million salary for 2026-27". That is a filed
 * figure, and it beats anything back-solved from a reported term + total, which
 * has to assume a raise shape the press release never gives. Porziņģis is the
 * case that exposed it: his 2yr/$40M extension is FLAT $20M/$20M, but split
 * with standard raises it books $19,230,769 — $769,231 light, and the only
 * per-player disagreement left between our Golden State sheet and Spotrac's.
 *
 * Requires the word "fully": "UTA guaranteed $200k for 2026-27" is a PARTIAL
 * guarantee on a bigger salary, not the salary itself.
 */
const STATED_SALARY = new Map<string, { amount: number; guaranteed: boolean; curated: boolean }>();
for (const t of TRANSACTIONS) {
  // Two phrasings. "Fully guaranteed $X … for 2026-27" is the feed's own and
  // says the guarantee along with the figure; "counts $X against the cap for
  // 2026-27" is the curated form for a cap hit that IS known (Spotrac's team
  // figure moved by exactly it) when the guarantee is not, so the row states
  // only what it knows and the booked guarantee is left alone.
  const m =
    t.detail.match(/fully guaranteed \$([\d.]+)\s*(million|k)\b[^.]*for 2026-27/i) ??
    t.detail.match(/counts \$([\d.]+)\s*(million|k)\b against the cap for 2026-27/i);
  if (!m) continue;
  // Rounded: "$7.660317 million" × 1e6 is 7660317.000000001 in floating point,
  // and a cap hit is a whole number of dollars.
  const amount = Math.round(Number(m[1]) * (m[2]!.toLowerCase() === "k" ? 1_000 : 1_000_000));
  const k = normName(t.player);
  // A curated row (manual-moves.json, which carries a `why`) states a figure
  // with its evidence; a feed row states a rounded one ("$5.6 million").
  if (!STATED_SALARY.has(k)) STATED_SALARY.set(k, { amount, guaranteed: /fully guaranteed/i.test(t.detail), curated: typeof (t as { why?: string }).why === "string" }); // newest row wins
}
function applyStatedSalaries(contracts: Contract[]): Contract[] {
  return contracts.map((c) => {
    if (c.deadMoney) return c;
    const stated = STATED_SALARY.get(normName(c.playerName));
    if (stated == null) return c;
    const cur = c.years.find((y) => y.leagueYear === YEAR);
    const laidOut = LAID_OUT.has(c.playerId);
    if (stated.curated) CURATED_STATED.add(c.playerId);
    else BACK_SOLVED.add(c.playerId);
    // "Indiana (IND) fully guaranteed $2.58 million salary for 2026-27" on a
    // row the scraped sheet ends in 2025-26 (Quenton Jackson): a guaranteed
    // 2026-27 salary IS a 2026-27 season, so the statement creates it.
    if (!cur)
      return {
        ...c,
        years: [...c.years, { leagueYear: YEAR, salary: stated.amount, guarantee: stated.guaranteed ? ("full" as const) : ("non_guaranteed" as const) }],
      };
    if (cur.salary === stated.amount) return c;
    // A stated first year on a deal the sheet BACK-SOLVED moves the rest of
    // that deal with it, so the reported total still holds: Porzingis's
    // 2yr/$40M is $20M and $20M, and stating the first left the second at the
    // 8% back-solve's $20.77M — $40.77M in all, and an extension card that
    // could not find its own seasons.
    const later = c.years.filter((y) => y.leagueYear > YEAR);
    const laterSum = later.reduce((s, y) => s + y.salary, 0);
    const factor = laidOut && laterSum > 0 ? Math.max(0, (cur.salary + laterSum - stated.amount) / laterSum) : 1;
    return {
      ...c,
      years: c.years.map((y) =>
        y.leagueYear === YEAR
          ? { ...y, salary: stated.amount, guarantee: stated.guaranteed ? ("full" as const) : y.guarantee }
          : y.leagueYear > YEAR && factor !== 1
            ? { ...y, salary: Math.round(y.salary * factor) }
            : y,
      ),
    };
  });
}

/**
 * Performance incentives, from Spotrac's cap tables (player-incentives-2026.json).
 * Basketball-Reference's contract table carries none of them, and they are
 * what separates Salary from Apron Team Salary: a likely bonus is Salary, an
 * unlikely one is excluded from Salary (Art. VII §3(d)) and added back for the
 * aprons (§2(e)(1)(i)). Toronto reads $6.6M higher on the apron than on the
 * cap for Quickley's, Barrett's and Poeltl's unlikely money alone. The row's
 * `salary` stays the cap hit; the bonuses ride alongside it for the engine's
 * apronTeamSalary. Matched by name and team, or by name where unique.
 */
/** Spotrac's spelling → the sheet's, where the two disagree on a first name. */
const SPOTRAC_ALIASES: Record<string, string> = {
  "nicolas claxton": "nic claxton",
  "herb jones": "herbert jones",
  "nahshon hyland": "bones hyland",
  "mohamed bamba": "mo bamba",
  "sviatoslav mykhailiuk": "svi mykhailiuk",
  "cameron christie": "cam christie",
};
/** A name as Spotrac prints it → the key the sheet's players are joined on. */
export function spotracKey(name: string): string {
  const k = normName(name);
  return SPOTRAC_ALIASES[k] ?? k;
}
/** Spotrac's rows for a player, by normalized (sheet) name; team disambiguates. */
const SPOTRAC_BY_NAME = (() => {
  const byName = new Map<string, (typeof SPOTRAC_CAP_HITS_2026)[string][]>();
  for (const v of Object.values(SPOTRAC_CAP_HITS_2026)) {
    const raw = normName(v.name);
    const k = SPOTRAC_ALIASES[raw] ?? raw;
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k)!.push(v);
  }
  return byName;
})();
function spotracRowFor(c: Contract) {
  const cands = SPOTRAC_BY_NAME.get(normName(c.playerName));
  if (!cands) return undefined;
  return cands.find((x) => x.team === c.teamId) ?? (cands.length === 1 ? cands[0] : undefined);
}

/** Whether he is on a first-round pick's rookie scale contract, whose team
 * options come due on Oct. 31 and not June 29 (Art. VIII §1(a)). */
export const onRookieScale = (c: Contract) => spotracRowFor(c)?.type === "RK-1ST";

function applyIncentives(contracts: Contract[]): Contract[] {
  return contracts.map((c) => {
    if (c.deadMoney) return c;
    const v = spotracRowFor(c);
    if (!v || !c.years.some((y) => y.leagueYear === YEAR && y.salary > 0)) return c;
    return {
      ...c,
      years: c.years.map((y) =>
        y.leagueYear === YEAR
          ? {
              ...y,
              likelyBonus: v.likely > 0 ? v.likely : y.likelyBonus,
              unlikelyBonus: v.unlikely > 0 ? v.unlikely : y.unlikelyBonus,
              excludedPerformanceBonus: v.unlikely > 0 ? v.unlikely : y.excludedPerformanceBonus,
            }
          : y,
      ),
    };
  });
}

/** What applyFiledSalaries replaced, for the tests and the commit log. */
export const ADOPTED_FILINGS: { player: string; team: string; from: number; to: number; tradeBonus?: number }[] = [];

/**
 * A FILED first-year figure beats a back-solved one. The feed reports a deal
 * as a term and a total, and the sheet lays that out at an assumed raise
 * shape; Spotrac's cap table carries the filed structure. Coby White's
 * 3yr/$74M is $26,811,593 this season and DESCENDS; Trae Young's 4yr/$212.8M
 * starts at the $49,488,300 maximum; Jusuf Nurkić's is flat. Each read
 * $0.7M–$4M off at 5% or 8% raises. So where a row is one the sheet
 * back-solved (BACK_SOLVED), Spotrac lists the same player on the same team,
 * and the two figures are within 25% of each other — the same deal, shaped
 * differently — the filed cap hit is booked and the later seasons are scaled
 * so the reported total still holds. A curated stated salary is never
 * replaced, nor is a deemed one-year veteran minimum (Art. VII §3(f), which
 * Spotrac applies to most and not all). Every replacement is listed in
 * ADOPTED_FILINGS.
 */
function applyFiledSalaries(contracts: Contract[]): Contract[] {
  const vetMinScale = new Set(Object.values(C.minimumSalaries));
  return contracts.map((c) => {
    if (c.deadMoney || CURATED_STATED.has(c.playerId)) return c;
    const v = spotracRowFor(c);
    if (!v || !(v.cap > 0)) return c;
    const cur = c.years.find((y) => y.leagueYear === YEAR);
    if (!cur || cur.salary <= 0 || cur.salary === v.cap) return c;
    // A scraped sheet row is replaced only on an exact identity: the sheet
    // carries the BASE and omits a likely bonus (Dillon Brooks: $19,992,727
    // plus $1,000,000 likely is Spotrac's $20,992,727), or it carries base
    // PLUS the unlikely money Basketball-Reference sometimes folds in (Aaron
    // Wiggins). Either is arithmetic, not a judgment about whose number wins.
    const bonus = v.tradeBonus ?? 0;
    // A trade bonus paid on this offseason's trade is prorated onto every
    // remaining season's cap hit (Jaylen Brown's 7%: $657,622 a year on top
    // of a $57,078,728 base after the Jul 1 trade; Finney-Smith's $861,974
    // after Jul 6). Spotrac folds it into the cap hit without itemizing it,
    // so the identity is on the base: the sheet has exactly their base and
    // their cap hit runs past base plus likely.
    const proration =
      (bonus > 0 && (cur.salary === v.cap - bonus || cur.salary === v.base + v.likely)) ||
      (cur.salary === v.base && v.cap > v.base + v.likely);
    const identity =
      (v.likely > 0 && cur.salary === v.cap - v.likely) ||
      (v.unlikely > 0 && cur.salary === v.cap + v.unlikely) ||
      proration;
    if (!identity) {
      if (!BACK_SOLVED.has(c.playerId)) return c;
      if (Math.abs(cur.salary - v.cap) > 0.25 * v.cap) return c;
      if (cur.salary === C.minimumSalaries[2] && vetMinScale.has(v.cap)) return c;
    }
    // A trade bonus is named as one, so a replay of the trade that paid it can
    // take it back off (replayRewind.ts).
    ADOPTED_FILINGS.push({ player: c.playerName, team: c.teamId, from: cur.salary, to: v.cap, ...(proration ? { tradeBonus: v.cap - cur.salary } : {}) });
    // What the later seasons do depends on why this one moved. An identity
    // is a fact about THIS season — a likely bonus the sheet left out, or
    // unlikely money it folded in — and says nothing about the next, except
    // a trade bonus's proration, which lands on each remaining season "in
    // proportion to the percentage of Base Compensation ... protected for lack
    // of skill" (Art. VII §3(b)(2)). Finney-Smith's two seasons after this one
    // aren't guaranteed, so all $861,974 is on this one.
    // Only a back-solve is re-spread: the filed first year replaces an assumed
    // one, and the later seasons of the SAME deal scale so the reported total
    // still holds. (Rescaling on an identity reached seasons that were never
    // back-solved: Dillon Brooks's Aug 8 extension years, filed figures, were
    // shaved 1.4% the day his 2026-27 likely bonus was booked.)
    if (identity) {
      IDENTITY_CORRECTED.add(c.playerId);
      const add = proration ? v.cap - cur.salary : 0;
      return {
        ...c,
        // Paid, and "in no event shall a trade bonus in a Contract be payable
        // more than once" (Art. XXIV §2(a)(vi)): his next trade adds nothing.
        ...(proration
          ? {
              tradeKickerPct: undefined,
              bonusInSalary: Object.fromEntries(c.years.map((y) => [y.leagueYear, y.leagueYear === YEAR ? add : y.leagueYear > YEAR ? Math.round(add * guaranteedShare(y)) : 0])),
            }
          : {}),
        years: c.years.map((y) =>
          y.leagueYear === YEAR ? { ...y, salary: v.cap } : y.leagueYear > YEAR && add ? { ...y, salary: y.salary + Math.round(add * guaranteedShare(y)) } : y,
        ),
      };
    }
    const fwd = c.years.filter((y) => y.leagueYear >= YEAR);
    const total = fwd.reduce((s, y) => s + y.salary, 0);
    const laterSum = total - cur.salary;
    const spread = LAID_OUT.has(c.playerId) && !SECOND_ROUND_EXCEPTION.has(normName(c.playerName));
    const factor = spread && laterSum > 0 && total - v.cap > 0 ? (total - v.cap) / laterSum : 1;
    return {
      ...c,
      years: c.years.map((y) =>
        y.leagueYear === YEAR
          ? { ...y, salary: v.cap }
          : y.leagueYear > YEAR
            ? { ...y, salary: Math.round(y.salary * factor) }
            : y,
      ),
    };
  });
}

/** The part of a season that is guaranteed, from 0 to 1. */
const guaranteedShare = (y: ContractYear) =>
  y.salary > 0 ? Math.min(1, (y.guaranteed ?? (y.guarantee === "non_guaranteed" ? 0 : y.salary)) / y.salary) : 0;

/** What applyFiledFutureSalaries replaced. */
export const ADOPTED_FILINGS_2027: { player: string; team: string; from: number; to: number }[] = [];

/**
 * The same rule one season out. A deal the sheet laid out from a reported
 * total carries an ASSUMED second season (5% or 8% raises), and every multi-
 * year view read it: Champagnie's extension came out rising and falling,
 * Porzingis's flat $20M/$20M came out $20M/$20.77M. Spotrac's 2027-28 tables
 * carry the filed figure. Where a row is back-solved, Spotrac lists the
 * player on the same team for 2027-28, and the two are within 25%, the filed
 * 2027-28 salary is booked. Rows the scraped sheet carries (filed figures
 * already) and seasons booked from a contract page are left alone.
 *
 * What the seasons after it are depends on where they came from:
 *  - filed one by one (`seasons` in fa-overrides.json): those;
 *  - a deal laid out from its total: `seasonsAfter`;
 *  - the scraped sheet's own seasons, written off another first year (a
 *    maximum on an estimated cap, a bonus left out): they move by the share
 *    this one did. Holding the old total instead is what put Bam Adebayo's
 *    2028-29 at $58,104,636, a raise of $4.7 million where the most the
 *    agreement allows is 8% of his first year, $3,959,064 (Dec 26, 2026).
 */
function applyFiledFutureSalaries(contracts: Contract[]): Contract[] {
  const NEXT = "2027-28";
  const byName = new Map<string, (typeof SPOTRAC_CAP_HITS_2027)[string][]>();
  for (const v of Object.values(SPOTRAC_CAP_HITS_2027)) {
    const raw = normName(v.name);
    const k = SPOTRAC_ALIASES[raw] ?? raw;
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k)!.push(v);
  }
  // Eligible: a back-solved deal; a row whose first year a curated statement
  // fixed (the max-tier rows the scrape had projected off an estimated cap —
  // Holmgren's $41.5M became $41,240,250, and his 2027-28 is 8% on THAT,
  // $44,539,470, not the scrape's $44.82M); and a row an identity corrected.
  const eligible = (id: string) => BACK_SOLVED.has(id) || CURATED_STATED.has(id) || IDENTITY_CORRECTED.has(id);
  return contracts.map((c) => {
    if (c.deadMoney || !eligible(c.playerId)) return c;
    const cands = byName.get(normName(c.playerName));
    const v = cands?.find((x) => x.team === c.teamId) ?? (cands?.length === 1 ? cands[0] : undefined);
    if (!v || !(v.cap > 0) || v.team !== c.teamId) return c;
    const nxt = c.years.find((y) => y.leagueYear === NEXT);
    if (!nxt || nxt.salary <= 0 || nxt.estimated) return c;
    if (nxt.salary === v.cap && !LAID_OUT.has(c.playerId)) return c;
    if (Math.abs(nxt.salary - v.cap) > 0.25 * v.cap) return c;
    if (nxt.salary !== v.cap) ADOPTED_FILINGS_2027.push({ player: c.playerName, team: c.teamId, from: nxt.salary, to: v.cap });
    const later = LAID_OUT.has(c.playerId) ? seasonsAfter(c, v.cap) : undefined;
    const share = v.cap / nxt.salary;
    return {
      ...c,
      years: c.years.map((y) =>
        y.leagueYear === NEXT ? { ...y, salary: v.cap } : y.leagueYear > NEXT ? { ...y, salary: later ? later.get(y.leagueYear)! : Math.round(y.salary * share) } : y,
      ),
    };
  });
}

/** Deals whose later seasons nothing settles: not filed one by one, and not
 * the same raise every season. They hold the total and nothing more. The test
 * fails while there is one. */
export const UNSETTLED_SEASONS: string[] = [];

/**
 * The seasons after 2027-28 of a deal laid out from its total, once this
 * season and next are filed. A second-round-exception deal's are the minimum
 * scale's already. Any other has the same raise every season unless something
 * says otherwise, and no season can be under the minimum for the service he
 * will have by then (Art. II §6(a)): Ron Harper Jr.'s last one is the minimum
 * and not a 5% raise. The reported total says whether that is his contract, to
 * the dollar where Spotrac gives it to the dollar.
 */
function seasonsAfter(c: Contract, next: number): Map<string, number> {
  const k = normName(c.playerName);
  const fwd = c.years.filter((y) => y.leagueYear >= YEAR);
  const after = fwd.slice(2);
  const as = (pay: number[]) => new Map(after.map((y, i) => [y.leagueYear, pay[i]!]));
  if (SECOND_ROUND_EXCEPTION.has(k)) return as(after.map((y) => y.salary));
  const filed = FA_OVERRIDES[k]?.seasons;
  if (filed) return as(after.map((y) => filed[y.leagueYear] ?? y.salary));
  if (after.length === 0) return as([]);
  const first = fwd[0]!.salary;
  const total = SIGNINGS[k]?.years === fwd.length ? SIGNINGS[k]!.total : fwd.reduce((s, y) => s + y.salary, 0);
  const left = total - first - next;
  const yos = EXPERIENCE[c.playerId];
  const even = after.map((_, i) => Math.max(Math.round(next + (next - first) * (i + 1)), yos == null ? 0 : scaleMinimum(yos, i + 2)));
  const off = left - even.reduce((s, x) => s + x, 0);
  // A dollar or two of rounding goes on the last season.
  if (Math.abs(off) <= after.length + 2) even[even.length - 1]! += off;
  if (Math.abs(off) <= FEED_ROUNDING) return as(even);
  // One season left is whatever the total has left (Kevin Huerter's falls 8%
  // and then holds).
  if (after.length === 1) return as([left]);
  UNSETTLED_SEASONS.push(c.playerName);
  const was = after.reduce((s, y) => s + y.salary, 0);
  return as(after.map((y) => Math.round((y.salary * left) / was)));
}

/** Years of service on every row, for the engine's minimum, max and apron
 * addback rules — a curated stub may state its own (Diallo: 0). */
function stampYearsOfService(contracts: Contract[]): Contract[] {
  return contracts.map((c) =>
    c.yearsOfService != null || EXPERIENCE[c.playerId] == null ? c : { ...c, yearsOfService: EXPERIENCE[c.playerId] },
  );
}

/* ------------------------------ WHEN HE CAN BE TRADED ------------------------------ */

/** `iso` plus `n` calendar months, the CBA's "three (3) months following". */
export function isoPlusMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d!, last));
  return t.toISOString().slice(0, 10);
}
const later = (a: string, b: string) => (a > b ? a : b);
const md = (iso: string) => shortDate(iso).replace(/, \d{4}$/, "");

/**
 * The day a player acquired by trade on `acquired` can first be combined with
 * other salaries: two months on (Art. VII §6(j)(4)(i)). The same sentence
 * carries a proviso the two-month count alone gets wrong: a player acquired
 * "on or before December 16" is free of the restriction if he is traded "on
 * or after the day prior to the NBA trade deadline". Someone acquired Dec. 14
 * would otherwise read as frozen until Feb. 14, three days past the deadline.
 */
export function aggregateFromFor(acquired: string): string {
  const twoMonths = isoPlusMonths(acquired, 2);
  const dec16 = isoPlusDays(CALENDAR.dec15, 1);
  const eve = dayBefore(CALENDAR.tradeDeadline);
  return acquired > CALENDAR.leagueYearOpens && acquired <= dec16 && twoMonths > eve ? eve : twoMonths;
}

/** Each player's feed rows, oldest first. */
const ROWS_BY_PLAYER = (() => {
  const out = new Map<string, { iso: string; type: string; detail: string }[]>();
  for (const t of TRANSACTIONS) {
    const iso = feedIso(t.date);
    if (!iso) continue;
    const raw = normName(t.player);
    const k = SPOTRAC_ALIASES[raw] ?? raw;
    (out.get(k) ?? out.set(k, []).get(k)!).push({ iso, type: t.type, detail: t.detail });
  }
  for (const rows of out.values()) rows.sort((a, b) => a.iso.localeCompare(b.iso));
  return out;
})();
const teamOf = (detail: string) => detail.match(/with [^(]*\(([A-Za-z]{2,4})\)/)?.[1];
const RAW_TEAM = new Map(base.contracts.filter((c) => !c.deadMoney).map((c) => [c.playerId, c.teamId]));

/** Re-signed with Bird or Early Bird rights for a 20%+ raise while over the
 * cap, so not tradeable until Jan 15 (Art. VII §8(d)(iii)): Hoops Rumors'
 * running list, "Players Who Can't Be Traded Until January 15" (Aug 2026,
 * updated for Duren's Oct 2 deal). Spencer Jones is on it: Denver matched
 * his offer sheet with Bird rights, over the cap, for more than 120%. */
const JAN15_REPORTED = new Set(
  ["Coby White", "Spencer Jones", "Jalen Duren", "Tari Eason", "Jordan Miller", "Austin Reaves", "Gary Trent Jr.", "Jaylen Clark",
    "Ayo Dosunmu", "Landry Shamet", "Collin Gillespie", "Jordan Goodwin", "Mark Williams"].map(normName),
);

/** Players who can veto a trade in 2026-27: Hoops Rumors, "NBA Players Who
 * Can Veto Trades In 2026/27" (Jul 29, edited through Sep). A veto isn't a
 * freeze; with his consent the trade goes. The one-year re-signs are Art.
 * VII §8(b): a player on a one-year deal (option years aside) who would have
 * Bird or Early Bird rights when it ends. Melton and Payton II are on the
 * list and unmarked on Hoops Rumors' Oct 20 Dec. 15 list; the dedicated list
 * is the one kept. */
const VETO_REPORTED = new Map<string, string>([
  ["Damian Lillard", "has a no-trade clause in his contract"],
  ...["Bradley Beal", "Thomas Bryant", "Simone Fontecchio", "Javonte Green", "Al Horford", "Jonathan Isaac",
    "De'Anthony Melton", "Gary Payton II", "Kenrich Williams"].map(
    (n) => [n, "re-signed for one season and will have Bird rights when it ends, so he must consent to any trade this season (Art. VII §8(b))"] as [string, string],
  ),
].map(([n, why]) => [normName(n), why]));
/** Re-signs shaped like §8(d)(iii) on the sheet (own team, 20%+ raise, over
 * the minimum, team over the cap), Bird rights unknown. The test holds each
 * one to the reported list or a named reason. */
export const JAN15_SHAPED = new Set<string>();

/**
 * Dates every trade freeze on the sheet, from the day the contract was
 * signed (Art. VII §8(d), §8(f); Art. XI §5(j)), and the two-month window in
 * which a player acquired by trade can't have his salary combined with
 * others' (§6(j)(4)(i)). The board's Today / Deadline switch reads these.
 */
function stampTradeEligibility(contracts: Contract[]): Contract[] {
  const capSalary = new Map<string, number>();
  for (const c of contracts) if (!c.twoWay) capSalary.set(c.teamId, (capSalary.get(c.teamId) ?? 0) + salaryForYear(c, YEAR));
  return contracts.map((c) => {
    if (c.deadMoney) return c;
    const rows = ROWS_BY_PLAYER.get(normName(c.playerName)) ?? [];
    const lastRelease = [...rows].reverse().find((r) => r.type === "Release")?.iso ?? "";
    // A waiver claim takes over the contract he already had, signed when it
    // was signed (Tony Bradley's Sep 30 Exhibit 9, claimed by Utah Oct 17).
    const claimed = rows.some((r) => r.iso >= lastRelease && /Claimed off waivers/i.test(r.detail));
    const since = claimed ? CALENDAR.leagueYearOpens : later(CALENDAR.leagueYearOpens, lastRelease);
    const deal = (r: { type: string; detail: string }) => r.type === "Signing" && !/Two-Way contract with|10-day|extension/i.test(r.detail);
    // A signing on the day of the release counts when it is with another
    // team: Milwaukee let Gary Trent Jr. go on Dec 25, 2026 and he signed with
    // Portland that night, without waivers. With the same team it is the
    // contract that was ended.
    const cutBy = [...rows].reverse().find((r) => r.type === "Release")?.detail.match(/\(([A-Za-z]{2,4})\)/)?.[1];
    const after = (r: { iso: string; detail: string }) => r.iso > since || (r.iso === lastRelease && r.iso === since && !!cutBy && stdTeam(teamOf(r.detail) ?? cutBy) !== stdTeam(cutBy));
    // The signing itself where the feed has it; "Agreed to" where that is
    // all it has (it's the earlier date, so the freeze reads a day or two
    // short at worst, and Dec 15 covers most of them anyway).
    const signedRows = rows.filter((r) => deal(r) && after(r) && /^Signed/i.test(r.detail));
    const signings = signedRows.length ? signedRows : rows.filter((r) => deal(r) && after(r) && /^Agreed/i.test(r.detail));
    const out: Contract = { ...c };
    const veto = VETO_REPORTED.get(normName(c.playerName));
    if (veto) out.vetoReason = veto;

    // A player acquired by trade: two months before his salary can be combined.
    const traded = [...rows].reverse().find((r) => r.type === "Trade" && r.iso > CALENDAR.leagueYearOpens && new RegExp(`Traded to [^(]*\\(${c.teamId}\\)`).test(r.detail));
    if (traded) {
      out.noAggregate = true;
      out.aggregateFrom = aggregateFromFor(traded.iso);
    }

    if (!c.restriction || /^10-day/.test(c.restriction)) return out;
    // A freeze curated with its own date ("…not trade-eligible until Jan 6,
    // 2027" on Queta's five-season extension) keeps the date it states.
    // An extension the feed shows SIGNED is dated from that row instead: the
    // CBA counts from signing, and a curated note can carry the agreement day
    // (Pritchard agreed Oct 13 and signed Oct 16).
    const extSigned = rows.some((r) => /extension/i.test(r.detail) && /^Signed/i.test(r.detail));
    const stated = c.restriction.match(/until ([A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})/);
    if (stated && !/Dec\. 15\)$/.test(c.restriction) && !(extSigned && /extend/i.test(c.restriction))) {
      const iso = feedIso(stated[1]!.replace(".", ""));
      if (iso) {
        const sec = c.restriction.match(/§\s?\d+\([a-z]\)(?:\([ivx]+\))?/)?.[0];
        return { ...out, tradeableFrom: iso, restrictionCite: sec ? `2023 CBA Art. VII ${sec.replace(/\s/g, "")}` : "2023 CBA Art. VII §8" };
      }
    }
    // The contract he is on is the last one he signed with this team. Orlando
    // Robinson signed an Exhibit 10 with Chicago on Sep 25 and his standard
    // deal on Nov 13, with no release between them in the feed; the first
    // read him tradeable Dec 25, and it is Feb 13, after the deadline.
    const withTeam = signings.filter((r) => teamOf(r.detail) === c.teamId);
    const signedRow = withTeam[withTeam.length - 1] ?? signings[0];
    const signed = signedRow?.iso;
    // Signing a standard deal while on a two-way is a free-agent signing,
    // three months and Dec. 15, even for a draft pick (§8(d)(ii) names it).
    const wasTwoWay = !!signed && rows.some((r) => r.iso < signed && /Two-Way contract with/i.test(r.detail));

    if (/30-day/.test(c.restriction) && !wasTwoWay) {
      const from = isoPlusDays(signed ?? "2026-07-06", 30);
      out.restriction = `signed his rookie contract${signed ? ` ${md(signed)}` : ""}; draft picks can't be traded for 30 days, so he's tradeable ${shortDate(from)}`;
      out.tradeableFrom = from;
      out.restrictionCite = "2023 CBA Art. VII §8(d)(i)";
      return out;
    }
    if (/extend-and-trade|^extended/.test(c.restriction)) {
      const exts = [...rows].reverse().filter((r) => /extension/i.test(r.detail));
      const extRow = exts.find((r) => /^Signed/i.test(r.detail)) ?? exts[0];
      // §8(f)(i) reaches Section 7(a) (veteran) extensions only; a rookie-scale
      // extension (7(b)) carries the poison pill instead, and no freeze.
      if (extRow && /Rookie Scale/i.test(extRow.detail)) return { ...out, restriction: undefined };
      const ext = extRow?.iso ?? signed;
      if (!ext) return out;
      const from = isoPlusMonths(ext, 6);
      out.restriction = `extended ${md(ext)} past what an extend-and-trade allows, which freezes him for six months: tradeable ${shortDate(from)}`;
      out.tradeableFrom = from;
      out.restrictionCite = "2023 CBA Art. VII §8(f)(i)";
      return out;
    }
    if (!signed) return out;
    // A Draft Rookie — a drafted player signing his first NBA contract, here
    // a draft-rights stash (Biberovic, via a draft-rights trade; Diop and
    // Marković, via the second-round exception) — waits 30 days, not for
    // Dec. 15 (§8(d)(i)). A two-way converted to standard is a free agent
    // (§8(d)(ii) says so), which is why Jaden Bradley is not one.
    const draftRights =
      !RAW_TEAM.has(c.playerId) && !wasTwoWay && (c.yearsOfService ?? EXPERIENCE[c.playerId] ?? 0) === 0 &&
      (/via 2nd-round exception/i.test(signedRow!.detail) || rows.some((r) => r.type === "Trade" && r.iso <= signed));
    if (draftRights) {
      const from = isoPlusDays(signed, 30);
      out.restriction = `signed his first NBA contract ${md(signed)} with the team holding his draft rights, so he waited 30 days: tradeable ${shortDate(from)}`;
      out.tradeableFrom = from;
      out.restrictionCite = "2023 CBA Art. VII §8(d)(i)";
      return out;
    }
    // A matched offer sheet: for a year he can veto any trade, and nobody may
    // send him to the team whose sheet was matched (Art. XI §5(j)). Neither is
    // a freeze — he is tradeable with consent on his free-agent date.
    const sheet = signedRow!.detail.match(/match(?:ing|ed) Offer Sheet from [^(]*\(([A-Za-z]{2,4})\)/i);
    if (sheet) {
      const year = isoPlusMonths(signed, 12);
      out.notTradeableTo = sheet[1]!;
      out.notTradeableToUntil = year;
      out.vetoReason = `had his offer sheet matched ${md(signed)}, so for a year he must consent to any trade, and can't be sent to ${sheet[1]} until ${shortDate(year)} (Art. XI §5(j))`;
    }
    // §8(d)(iii): a Bird or Early Bird re-sign with his prior team for more
    // than 120% of his last salary, over the cap after it, waits for Jan 15.
    // The feed can't tell Bird rights from Non-Bird, so the reported list
    // decides; the shape test below only flags re-signs to check against it.
    const prior = c.years.find((y) => y.leagueYear === "2025-26")?.salary ?? 0;
    const y1 = salaryForYear(c, YEAR);
    const ownMin = C.minimumSalaries[Math.min(10, c.yearsOfService ?? EXPERIENCE[c.playerId] ?? 0)] ?? 0;
    if (RAW_TEAM.get(c.playerId) === c.teamId && prior > 0 && y1 > prior * 1.2 && y1 > ownMin + 1 && (capSalary.get(c.teamId) ?? 0) > C.salaryCap)
      JAN15_SHAPED.add(c.playerName);
    // The list is July's re-signings. A player let go since is on a new deal.
    const birdRaise = JAN15_REPORTED.has(normName(c.playerName)) && lastRelease < CALENDAR.leagueYearOpens;
    const floor = birdRaise ? CALENDAR.jan15 : CALENDAR.dec15;
    const from = later(floor, isoPlusMonths(signed, 3));
    const why = birdRaise
      ? `re-signed ${md(signed)} for more than 120% of his old salary while over the cap, so he waits for the later of Jan. 15 and three months`
      : `signed as a free agent ${md(signed)}, so he waits for the later of Dec. 15 and three months`;
    out.restriction = `${why}: tradeable ${shortDate(from)}`;
    out.tradeableFrom = from;
    out.restrictionCite = birdRaise ? "2023 CBA Art. VII §8(d)(iii)" : "2023 CBA Art. VII §8(d)(ii)";
    return out;
  });
}

/* ------------------------------- SET-OFF ------------------------------- */
//
// A team that waives a player and still owes him has the charge reduced when
// another team pays him more than the one-year minimum in a season the old
// contract covered: half the difference (Art. XXVII §1(a)). It reaches Team
// Salary because that counts what is "paid or to be paid" to a waived player
// (Art. VII §4(a)(1)(i)).
//
// Who, when and why is in set-offs.json; the engine does the arithmetic. The
// reduction is applied after the regular season it was earned in (Bobby
// Marks on Lillard, Jul 17, 2025: "applied after the 2025/26 regular
// season"), so an entry for the season in progress is computed here and
// held. Milwaukee's charge for Lillard is $21,311,052 this season for the
// $14,104,000 Portland paid him last season, and falls again in April.

export interface SetOffLine {
  player: string;
  firstTeam: string;
  subsequentTeam: string;
  season: string;
  /** The reduction for that season's earnings, and per stretched season. */
  amount: number;
  perYear: number;
  stretched: boolean;
  /** False while the season it was earned in is still being played. */
  applied: boolean;
  why: string;
}
export const SET_OFF_LEDGER: SetOffLine[] = SET_OFFS.map((e) => {
  const scale = LEAGUE_CONSTANTS[e.terminatedIn];
  if (!scale) throw new Error(`set-offs.json: no minimum scale on file for ${e.terminatedIn} (${e.player})`);
  const r = setOff({ earned: e.earned, yearsOfServiceAtTermination: e.yearsOfServiceAtTermination, stretchedOver: e.stretchedOver }, scale);
  return {
    player: e.player,
    firstTeam: e.firstTeam,
    subsequentTeam: e.subsequentTeam,
    season: e.season,
    amount: r.amount,
    perYear: r.perYear,
    stretched: (e.stretchedOver ?? 1) > 1,
    applied: e.season < YEAR || (e.season === YEAR && DATA_AS_OF > CALENDAR.regularSeasonEnd),
    why: e.why,
  };
});

function applySetOffs(contracts: Contract[]): Contract[] {
  const applied = SET_OFF_LEDGER.filter((l) => l.applied && l.amount > 0);
  if (!applied.length) return contracts;
  return contracts.map((c) => {
    if (!c.deadMoney) return c;
    const mine = applied.filter((l) => l.firstTeam === c.teamId && normName(l.player) === normName(c.playerName));
    if (!mine.length) return c;
    // A stretched charge loses the same amount in every season of the
    // stretch (§5(a)); an unstretched one loses it in the season it was for.
    const off = (leagueYear: string) => mine.reduce((s, l) => s + (l.stretched ? l.perYear : l.season === leagueYear ? l.amount : 0), 0);
    return { ...c, years: c.years.map((y) => ({ ...y, salary: Math.max(0, y.salary - off(y.leagueYear)) })) };
  });
}

/**
 * Contracts the league cut short under a circumvention ruling
 * (league-rulings.json). On Dec 19, 2026 it made Gary Trent Jr.'s four-year
 * Bucks contract a one-year contract the Bucks may not trade, and kept the
 * other three seasons on their books. So his row ends with 2026-27, his
 * freeze has no end date, and a dead-money row beside it carries the charges.
 *
 * Milwaukee let him go six days later. What it still owes him for this season
 * is a dead-money row by then, and the charges go on the end of it: a player
 * leaving does not take them with him.
 */
function applyAmendedContracts(contracts: Contract[]): Contract[] {
  return AMENDED_CONTRACTS.reduce((cs, a) => {
    const charges = Object.entries(a.charges).map(([leagueYear, salary]) => ({ leagueYear, salary, guarantee: "full" as const }));
    const i = cs.findIndex((c) => c.playerId === a.playerId && !c.deadMoney && c.teamId === a.team);
    if (i < 0) {
      const row = cs.findIndex((c) => c.deadMoney && c.teamId === a.team && normName(c.playerName) === normName(a.person));
      if (row >= 0) return cs.map((c, k) => (k === row ? { ...c, years: [...c.years.filter((y) => y.leagueYear <= a.lastSeason), ...charges] } : c));
      return [...cs, { playerId: `${a.playerId}::dead-${a.team}`, playerName: a.person, teamId: a.team, deadMoney: true, years: charges }];
    }
    const day = new Date(`${a.date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const out = [...cs];
    out[i] = {
      ...cs[i]!,
      years: cs[i]!.years.filter((y) => y.leagueYear <= a.lastSeason),
      restriction: `the league's ${day} ruling on how he was signed bars the ${teamMeta(a.team).name} from trading this contract`,
      restrictionCite: `NBA ruling, ${day} (2023 CBA Art. XIII)`,
      tradeableFrom: undefined,
    };
    out.push({
      playerId: `${a.playerId}::dead-${a.team}`,
      playerName: cs[i]!.playerName,
      teamId: a.team,
      deadMoney: true,
      years: charges,
    });
    return out;
  }, contracts);
}

/** Who has a trade bonus, from one sourced list (trade-bonuses.json). It has
 * the last word: a bonus a trade has paid is off the contract for good (Art.
 * XXIV §2(a)(vi)), and so is one the player gave up. */
function markTradeBonuses(contracts: Contract[]): Contract[] {
  const has = new Map(TRADE_BONUSES.map((b) => [normName(b.player), b]));
  const settled = new Set([
    ...TRADE_BONUSES_SETTLED.map((s) => normName(s.player)),
    ...ADOPTED_FILINGS.filter((a) => a.tradeBonus).map((a) => normName(a.player)),
  ]);
  return contracts.map((c) => {
    if (c.deadMoney) return c;
    const k = normName(c.playerName);
    const b = settled.has(k) ? undefined : has.get(k);
    if (!b && !(settled.has(k) && c.tradeKickerPct)) return c;
    return { ...c, tradeKickerPct: b?.pct, ...(b?.max ? { tradeKickerMax: b.max } : {}), ...(b?.maxSalaryPct ? { maxSalaryPct: b.maxSalaryPct } : {}) };
  });
}

/** Base working roster set: trades + signings applied, rookies added. */
export const BASE_CONTRACTS: Contract[] = markTradeBonuses(applyAmendedContracts(stampTradeEligibility(stampYearsOfService(applySetOffs(
  applyFiledFutureSalaries(applyFiledSalaries(
    applyIncentives(
      markGuarantees(
        deemVetMinimums(
          applyStatedSalaries(
            [...afterReleases, ...rookiesAfterTrades.contracts, ...STATED_DEAD_CAP].filter(
              (c) => !(c.deadMoney && SUPPRESSED_DEAD.has(normName(c.playerName))),
            ),
          ),
        ),
      ),
    )),
  )),
))));
export const TRADES_APPLIED = [...afterTrades.moved, ...rookiesAfterTrades.moved];
export const SIGNINGS_APPLIED = [...afterSignings.signed, ...afterSignedFA.signed];

/* ---------------- pure, contracts-parameterized helpers ---------------- */

/** The league as every ruling reads it. `moves` is the session on the board,
 * for what it changes besides contracts: a team that signs a player with its
 * taxpayer mid-level is under the same bar as one that did in July. */
export function leagueData(contracts: Contract[], moves: readonly Move[] = []): LeagueData {
  return { leagueYear: YEAR, teams: TEAMS, contracts, taxpayerMidLevel: taxpayerMidLevelUses(moves) };
}

/** Teams that have used the taxpayer mid-level this season, with who and when:
 * the feed's, and any the session on the board adds. Art. VII
 * §2(e)(2)(iii)(B) then closes rows A through F of the restrictions table to
 * them, whatever their payroll. */
export function taxpayerMidLevelUses(moves: readonly Move[] = []): Record<string, TaxpayerMidLevelUse> {
  const out: Record<string, TaxpayerMidLevelUse> = {};
  for (const [team, s] of Object.entries(FEED_TEAM_STATE)) {
    if (s.taxpayerMidLevel) out[team] = { on: s.taxpayerMidLevel.signed, player: s.taxpayerMidLevel.player };
    else if (s.midLevelWithinTaxpayer && wentOverFirstApron(moves).has(team)) out[team] = { on: SIM_DATE, player: s.midLevelWithinTaxpayer.player };
  }
  for (const m of moves) {
    if (m.kind === "sign" && m.mechanism === "tpmle") out[m.teamId] ??= { on: SIM_DATE, player: m.playerName };
  }
  return out;
}

/**
 * Teams with a small mid-level contract that have since gone over the first
 * apron. Under Art. VII §6(f)(5) such a team "will be deemed to have used the
 * Taxpayer Mid-Level Salary Exception instead of the Non-Taxpayer Mid-Level
 * Salary Exception for all purposes under this Article VII". Coming back under
 * later doesn't undo it, so every step of the session is looked at.
 */
const overFirstApronCache = new WeakMap<readonly Move[], Set<string>>();
let overFirstApronBase: Set<string> | undefined;
function wentOverFirstApron(moves: readonly Move[]): Set<string> {
  const known = moves.length ? overFirstApronCache.get(moves) : overFirstApronBase;
  if (known) return known;
  const teams = TEAM_IDS.filter((t) => FEED_TEAM_STATE[t]?.midLevelWithinTaxpayer);
  const out = new Set<string>();
  let cs = BASE_CONTRACTS;
  const look = () => {
    for (const t of teams) if (apronTeamSalary({ leagueYear: YEAR, teams: TEAMS, contracts: cs }, t, C) > C.firstApron + 1) out.add(t);
  };
  look();
  for (const m of moves) {
    cs = applyMove(cs, m);
    look();
  }
  if (moves.length) overFirstApronCache.set(moves, out);
  else overFirstApronBase = out;
  return out;
}

export function currentSalary(c: Contract): number {
  return salaryForYear(c, YEAR);
}
/** Years of service entering 2026-27 (defaults to a mid-career 8). */
export function experienceOf(playerId: string): number {
  return EXPERIENCE[playerId] ?? 8;
}
/** A REAL pre-existing obligation locking a team's own first for `year` —
 * owed outright or protected-out (it may not convey, so it can't be counted
 * on and it isn't the team's to trade). Swaps return undefined: the team
 * still ends that draft holding A first, just possibly a worse one, so the
 * year stays Stepien-covered and the pick stays formally theirs. */
export function lockedFirstEncumbrance(team: string, year: number) {
  const enc = firstEncumbranceOf(team, year);
  return enc && enc.status !== "swap" ? enc : undefined;
}

/** Art. VII §3(f) + Art. IV §6(h): a veteran with 3+ years of service on a
 * ONE-year contract at his minimum counts against the cap, tax, aprons, and
 * trade matching at the TWO-year minimum — the league reimburses his team the
 * difference. Multi-year minimum deals get no such treatment. Applied at
 * booking time so every consumer (team sums, tiers, matching) sees the deemed
 * number — the same convention as the cap-hit tables the base data uses. */
export function deemedMinSalary(
  playerId: string,
  salary: number,
  years: number,
  /** Sim moves pass their signing mechanism; feed bookings omit it. */
  mechanism?: string,
): number {
  if (years !== 1) return salary;
  if (experienceOf(playerId) < 3) return salary;
  if (mechanism !== undefined) {
    if (mechanism === "minimum") return Math.min(salary, C.minimumSalaries[2]!);
    // §3(f) keys on the CONTRACT, not the signing tool: a one-year deal AT
    // the player's applicable minimum is a minimum contract even via Bird
    // rights or cap room (the own-FA minimum re-sign is the common case).
    // Testing his OWN row keeps near-scale non-minimum deals (e.g. a $3.3M
    // BAE offer sitting near another YOS row) from misbooking.
    const ownMin =
      C.minimumSalaries[Math.min(experienceOf(playerId), 10)] ?? C.minimumSalaries[10]!;
    return salary <= ownMin + 1_000 ? Math.min(salary, C.minimumSalaries[2]!) : salary;
  }
  // Feed path — no mechanism metadata. "At his minimum": the salary sits on
  // the 3+ YOS scale (±$30k tolerates press-release rounding). Matching ANY
  // vet row — not just his own — keeps the rule working when the experience
  // table lacks the player (it defaults to 8 YOS, while a 15-year vet signs
  // at the 10+ figure).
  const onVetScale = Object.entries(C.minimumSalaries).some(
    ([yos, amt]) => Number(yos) >= 3 && Math.abs(salary - amt) <= 30_000,
  );
  if (!onVetScale) return salary;
  return Math.min(salary, C.minimumSalaries[2]!);
}
/** 0-99 OVR-style rating (undefined if the player has no 2025-26 sample). */
export function ratingOf(playerId: string): number | undefined {
  return RATINGS[playerId]?.rating;
}

/* --------------------------- Player impact & position -------------------- */

const mpConf = (mp: number) => Math.min(1, mp / 1600);

/** The hardened impact record for a player: exact Apron Value where the model
 * has it, else a minutes-shrunk box-half estimate, else a BPM/draft projection
 * — all mapped onto the model's own scale (av = 0-100, 50 = replacement;
 * pts = impact per 100 possessions, 0-centered). */
function impactEntry(c: Contract): {
  av: number; pts: number; unc: number; mp?: number; rapmp?: number; bpm?: number; tier: string; conf: string; src: string;
} {
  const e = IMPACT_2026.byId[c.playerId];
  if (e) return e;
  const r = RATINGS[c.playerId];
  let hyb: number;
  if (r) hyb = (IMPACT_2026.bpmFallback.slope * r.bpm + IMPACT_2026.bpmFallback.intercept) * mpConf(r.mp);
  else {
    const salary = salaryForYear(c, YEAR);
    hyb = 0.12 + Math.min(0.55, (salary / 12_000_000) * 0.55);
  }
  const tier =
    hyb >= 2.5 ? "MVP" : hyb >= 1.5 ? "All-NBA" : hyb >= 0.75 ? "High starter" : hyb >= 0.25 ? "Starter" : hyb >= -0.35 ? "Rotation" : "Depth";
  return {
    av: Math.max(0, Math.min(100, 50 + 12.5 * hyb)),
    pts: 3.35 * hyb,
    unc: 0.9 + 700 / ((r?.mp ?? 0) + 700),
    mp: r?.mp,
    bpm: r?.bpm,
    tier,
    conf: "low",
    src: "projected",
  };
}

export interface ImpactComponents {
  /** The DISPLAYED Apron Value (0-100) — identical to impactScoreOf/adjustedAv. */
  apronValue: number;
  /** Impact points/100 for the DISPLAYED value (adjustedPts), not the raw read. */
  impactPts: number;
  /** ± band around the displayed value, in Apron-Value units: this season's
   *  sampling error widened by half the gap to the three-season read — two
   *  estimates disagreeing is itself uncertainty the old band never carried. */
  uncertainty: number;
  /** The 2025-26 impact read (35% of where he starts the season) and ITS OWN
   *  tier, never presented as the headline's tier. */
  seasonAv: number;
  seasonTier: string;
  source: string;
  confidence: string;
  rapmp?: number;
  bpm?: number;
  /** Three seasons of BPM moved to his age now (65% of where he starts). */
  historyAv: number;
  /** Where he started this season: the two reads above, together. */
  startAv: number;
  /** This season so far, and the share of the rating it has earned. */
  now?: { bpm: number; mp: number; share: number };
  /** Age multiplier on the blended base (1 = no discount). */
  ageMult: number;
  /** Accolade credit added after aging (0-4.5 Apron-Value points). */
  accoladeBonus: number;
}

/** Provenance for the Apron Value tooltip — describes the DISPLAYED (adjusted)
 * number's own makeup: where he started the season (the 2025-26 impact read and
 * three seasons of BPM), what this season has moved it, the age multiplier and
 * the accolade credit. So the tooltip's headline, ± band and impact-pts match
 * the pill, instead of the lower raw input. */
export function impactComponents(c: Contract): ImpactComponents {
  const e = impactEntry(c);
  const historyAv = 50 + BPM_TO_AV * preseasonBpm(c.playerId);
  const start = startingBpm(c);
  const now = seasonSoFar(c.playerId, start);
  return {
    apronValue: adjustedAv(c),
    impactPts: adjustedPts(c),
    // e.unc is in impact-point units (×3.73 → av); plus half the season/history gap.
    uncertainty: e.unc * 3.73 + Math.abs(historyAv - e.av) * 0.5,
    seasonAv: e.av,
    seasonTier: e.tier,
    source: e.src,
    confidence: e.conf,
    rapmp: e.rapmp,
    bpm: e.bpm,
    historyAv,
    startAv: 50 + BPM_TO_AV * start,
    ...(now ? { now } : {}),
    ageMult: ageMult(ageOf(c.playerId)),
    accoladeBonus: AWARD_CREDIT * accoladeBonus(c.playerId),
  };
}

/** Team strength (current roster, minutes-weighted), or undefined if unknown. */
export function teamStrengthOf(team: string): TeamStrength | undefined {
  return TEAM_STRENGTH_2026[team];
}

export interface TeamProjection {
  baseNrtg: number; baseWins: number;
  projNrtg: number; projWins: number;
  deltaNrtg: number; deltaWins: number;
}

/** A full team's minutes budget for a season: 5 on the floor × 48 min × 82
 * games = 19,680 player-minutes to hand out. This is the scarce resource a
 * trade actually competes for. */
export const TEAM_MINUTES = 240 * 82;
const MAX_PLAYER_MINUTES = 3020; // ~36.8 MPG × 82 — the ceiling even iron-men live under
const HEALTHY_GAMES = 82; // a full season for anyone without a documented carrying injury
const ROTATION_POSITIONS = ["PG", "SG", "SF", "PF", "C"] as const;
const POS_MINUTES = TEAM_MINUTES / 5; // 3,936 minutes at each of the five on-court spots
// Where a player can slide when he has no MEASURED secondary — the spots next to
// his primary. Keeps the position budget from being so rigid that ordinary
// small-/big-lineup flexibility reads as a hole.
const POS_ADJACENT: Record<string, string[]> = {
  PG: ["SG"],
  SG: ["PG", "SF"],
  SF: ["SG", "PF"],
  PF: ["SF", "C"],
  C: ["PF"],
};

/** Real age entering 2026-27 (Basketball-Reference bio; falls back to
 * rookie-age-plus-service when a player has no NBA bio row yet). */
export function ageOf(playerId: string): number {
  const b = PLAYER_BIO_2026[playerId];
  if (b && b.age != null) return b.age + 1; // the 2025-26 table age, one year on
  return 20 + (EXPERIENCE[playerId] ?? 7);
}


/**
 * OFFSEASON injuries, from the transaction feed.
 *
 * The Basketball-Reference injury report we scrape is a snapshot of the season
 * just ended — every row in it is something that finished a 2025-26 campaign.
 * An injury suffered in AUGUST is invisible to it, which is how Shaedon Sharpe
 * tore a meniscus on Aug 24 and stayed a healthy 82-game starter on Portland's
 * projection: $20.1M of rotation minutes the model was still counting on.
 *
 * The wire carries these as plain prose ("Expected to miss six months with
 * Portland (POR) due to knee (torn meniscus) injury"), and a STATED duration is
 * better evidence than the recovery table below, which infers months from the
 * injury type. Parsed generally, so the next one lands on its own.
 */
const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12,
};
export interface StatedAbsence { months: number; date: Date; desc: string; name: string }

/**
 * How long the wire says a player is out, and what for.
 *
 * A RANGE takes its upper end. The same argument the recovery table below makes
 * applies here: teams sit players past the optimistic number, and reading "4-6
 * weeks" as four is the error that puts a rehabbing starter back on opening
 * night. An unparseable row returns null and the player stays healthy — a miss,
 * never a crash, because this runs over prose nobody controls.
 */
export function parseAbsence(detail: string): { months: number; desc: string } | null {
  const why = detail.match(/due to (.+?)(?:\s+injury)?\s*$/i)?.[1]?.trim();
  // "Expected to miss the [rest of the] season" — the whole thing, no number.
  if (/(?:expected to miss|out for)\s+(?:the\s+)?(?:rest of the\s+)?season/i.test(detail))
    return { months: 12, desc: why ?? detail };
  const m = detail.match(
    /(?:expected to miss|out(?:\s+for)?)\s+(?:approximately\s+|about\s+|~)?(\d+|[a-z]+)(?:\s*(?:-|–|to)\s*(\d+|[a-z]+))?[-\s](month|week)s?\b/i,
  );
  if (!m) return null;
  const num = (raw?: string) => {
    if (!raw) return undefined;
    const v = raw.toLowerCase();
    return /^\d+$/.test(v) ? Number(v) : WORD_NUMBERS[v];
  };
  const n = num(m[2]) ?? num(m[1]); // upper end of a range when there is one
  if (!n) return null;
  return { months: /week/i.test(m[3]!) ? n / 4.345 : n, desc: why ?? detail };
}
const STATED_ABSENCE: Map<string, StatedAbsence> = (() => {
  const out = new Map<string, StatedAbsence>();
  const byName = new Map<string, string>();
  for (const c of base.contracts) if (!c.deadMoney) byName.set(normName(c.playerName), c.playerId);
  const label = new Map<string, string>();
  for (const c of base.contracts) if (!c.deadMoney) label.set(c.playerId, c.playerName);
  for (const t of TRANSACTIONS) {
    const parsed = parseAbsence(t.detail);
    if (!parsed) continue;
    const { months, desc } = parsed;
    const id = byName.get(normName(t.player));
    const when = new Date(t.date);
    if (!id || Number.isNaN(when.getTime())) continue;
    // Newest-first feed: the first row for a player is his current status.
    if (!out.has(id)) out.set(id, { months, date: when, desc, name: label.get(id) ?? t.player });
  }
  return out;
})();

const teamOfPlayer = (playerId: string) =>
  BASE_CONTRACTS.find((c) => c.playerId === playerId && !c.deadMoney)?.teamId;

/** The real, current injury (torn ACL, out for season, …) for a player, from
 * the Basketball-Reference injury report, or from the wire when the injury is
 * newer than that report — undefined if healthy. */
export function injuryOf(playerId: string): PlayerInjury | undefined {
  const scraped = PLAYER_INJURIES_2026[playerId];
  const stated = STATED_ABSENCE.get(playerId);
  // A wire row that POSTDATES the scraped one is the current word on him.
  if (stated && (!scraped || new Date(scraped.date) < stated.date)) {
    const months = Math.round(stated.months * 10) / 10;
    return {
      name: scraped?.name ?? stated.name,
      team: scraped?.team ?? teamOfPlayer(playerId) ?? "",
      date: stated.date.toDateString(),
      desc: `Expected to miss ~${months} months — ${stated.desc}`,
      type: stated.desc,
      status: "out",
      gamesOut: 0,
    };
  }
  return scraped;
}

/** Opening night, as a local-midnight Date for the recovery arithmetic below.
 * (This was typed as Oct. 21 while every other table said Oct. 20.) */
const SEASON_START = (() => {
  const [y, m, d] = CALENDAR.openingNight.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
})();
/**
 * Injuries whose recovery is long enough to cross an offseason, with the months
 * a player is realistically unavailable from the date of injury.
 *
 * Twelve months is the honest number for all four. The medical literature
 * quotes 9-12 for an ACL and 9-12 for an Achilles, but NBA teams sit players
 * past the clinical window — and a torn patellar tendon routinely costs a full
 * year. Using the optimistic end put Jimmy Butler (ACL, January) back for 67 of
 * 82 games, which nobody who follows the sport would believe.
 */
const LONG_RECOVERY: [RegExp, number][] = [
  [/achilles/i, 12],
  [/\bacl\b|anterior cruciate/i, 12],
  [/patell?ar tendon|quad(riceps)? tendon/i, 12],
  [/microfracture/i, 12],
];

/**
 * Games a player is projected to be AVAILABLE for in 2026-27.
 *
 * The injury feed is a snapshot of last season's report, so every row is an
 * injury that ended a 2025-26 season. Subtracting those `gamesOut` from 82 —
 * which is what this used to do — charges next season for time missed last
 * season: Jimmy Butler's January knee and Moses Moody's March knee both ended
 * 2025-26 and both are long healed by camp, but they were being projected at
 * 54 and 52 games.
 *
 * What actually carries across an offseason is the injury TYPE. An Achilles or
 * ACL tear has a recovery measured in months, so one suffered late enough in
 * 2025-26 genuinely eats into 2026-27 — and the right estimate is the recovery
 * window from the injury DATE, not last season's games missed. Everything else
 * resolves over the summer.
 */
function projectedGames(playerId: string): number {
  const inj = PLAYER_INJURIES_2026[playerId];
  const inSeason = DATA_AS_OF >= CALENDAR.openingNight;
  // In season the report is about THIS season, and the scraper turns it into
  // games missed from the day of the pull (`basis` says from what: a reported
  // return, the sentence's own timeline, or how long players in his position
  // have stayed out). Jalen Williams's fractured fibula is not an ACL, and the
  // offseason rule below would have played him all year. `gamesOut` counts
  // from the pull, so it is a share of the games LEFT, put back on an 82-game
  // pace: the projection is the roster for the rest of the season, which is
  // all the simulator plays.
  //
  // It answers before the wire does, unless the wire is newer (the rule
  // injuryOf follows). Until Dec 23, 2026 an old wire row won: Sharpe's
  // August one spread his absence over all 82 games in December.
  const stated = STATED_ABSENCE.get(playerId);
  const wireIsNewer = !!stated && (!inj?.date || new Date(inj.date) < stated.date);
  if (inSeason && inj?.basis && !wireIsNewer) {
    const left = Math.max(1, inj.gamesLeft ?? PLAYER_INJURIES_GAMES_LEFT);
    return Math.max(0, Math.round(HEALTHY_GAMES * (1 - Math.min(1, inj.gamesOut / left))));
  }
  // A duration the wire STATED beats one inferred from the injury type.
  if (stated) return gamesAfter(stated.date, stated.months);
  if (!inj?.date) return HEALTHY_GAMES;
  // Match on TYPE as well as prose: Butler's row reads "Out For Season (Knee)"
  // and only names the torn ACL mid-sentence, while `type` says it outright.
  const text = `${inj.type ?? ""} ${inj.desc ?? ""}`;
  const months = LONG_RECOVERY.find(([re]) => re.test(text))?.[1];
  if (months == null) return HEALTHY_GAMES; // heals over the offseason
  const hurt = new Date(inj.date);
  if (Number.isNaN(hurt.getTime())) return HEALTHY_GAMES;
  return gamesAfter(hurt, months);
}

/** The games, on an 82-game pace, a player is projected to play from here. The
 * minutes on a rotation slot are over these games, so per-game minutes divide
 * by this and by nothing else. */
export const gamesProjectedFor = (playerId: string): number => projectedGames(playerId);

/** Games available once a recovery of `months` from `hurt` is served, on an
 * 82-game pace over what is left of the season (all of it, before it starts). */
function gamesAfter(hurt: Date, months: number): number {
  const back = new Date(hurt);
  back.setMonth(back.getMonth() + Math.floor(months));
  back.setDate(back.getDate() + Math.round((months % 1) * 30.44));
  const [y, m, d] = DATA_AS_OF.split("-").map(Number);
  const from = Math.max(SEASON_START.getTime(), new Date(y!, m! - 1, d!).getTime());
  if (back.getTime() <= from) return HEALTHY_GAMES; // cleared before the games being projected
  // Season runs ~5.5 months; pro-rate the games he's still rehabbing through.
  const end = SEASON_START.getTime() + 5.5 * 30.44 * 864e5;
  const missedShare = Math.min(1, (back.getTime() - from) / Math.max(864e5, end - from));
  return Math.max(0, Math.round(HEALTHY_GAMES * (1 - missedShare)));
}

/**
 * A player's projected 2026-27 rotation minutes, built from his established
 * per-game ROLE, not his depressed season total. A star who rested or missed a
 * stretch last year still projects to his real minutes-per-game — that's why a
 * 31-mpg guard reads like a 31-mpg guard, not a bench player. The one
 * adjustment is factual availability: a real carrying injury (torn ACL,
 * Achilles) costs him the games he'll actually miss to start the season, so a
 * player out for the year projects to zero and a mid-recovery star to a partial
 * one. No probabilistic "injury-prone" haircut — just role × real games.
 */
function projectedMinutes(playerId: string, priorMp: number, fallbackAv = 0, games = projectedGames(playerId)): number {
  const bio = PLAYER_BIO_2026[playerId];
  // A rookie has no bio playing-time row, so fall back to his projected
  // draft-slot minutes/game — otherwise he'd project to zero and never appear
  // in the rotation. He still competes for those minutes in allocateRotation.
  const rkMpg = PROJECTED_PLAYERS_2026[playerId]?.mpg;
  let mpg = bio && bio.mpg && bio.mpg > 0 ? bio.mpg : rkMpg != null ? rkMpg : priorMp / Math.max(1, bio?.g ?? 60);
  // A veteran who sat out the entire prior season (no bio row, no measured
  // minutes — the Kyrie/Lillard/Haliburton class) projects to zero here and
  // silently vanishes from the rotation while wearing a starter-grade impact
  // pill. Give him a role consistent with his adjusted value instead.
  if (mpg <= 0 && fallbackAv >= 42) mpg = Math.min(36, 8 + (fallbackAv - 40) * 1.3);
  return Math.min(MAX_PLAYER_MINUTES, Math.max(0, mpg * games));
}

/** Measured secondary positions (spots a player logged ≥12% of his minutes at). */
export function secondaryPositionsOf(playerId: string): string[] {
  return SECONDARY_POSITIONS_2026[playerId] ?? [];
}

/** Share of minutes a player spent at each position last season, where measured. */
export function positionSharesOf(playerId: string): Record<string, number> | undefined {
  return POSITION_SHARES_2026[playerId];
}

/** Every spot a player can fill, best-fit first — deliberately generous so the
 * rotation isn't rigid: his primary, every spot he actually logged real time at
 * (measured secondaries, ≥12% of minutes), AND the spots adjacent to his
 * primary. Deduped, primary first. Positionless-era flexibility, within reason
 * (a center still can't slot at the point). Unknown-position players stay fully
 * flexible so they never distort a team's balance. */
export function eligiblePositions(playerId: string): string[] {
  const primary = POSITIONS_2026[playerId];
  if (!primary) return [...ROTATION_POSITIONS];
  const out = [primary];
  for (const p of [...(SECONDARY_POSITIONS_2026[playerId] ?? []), ...(POS_ADJACENT[primary] ?? [])]) {
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

export interface RotationSlot {
  playerId: string;
  playerName: string;
  minutes: number;
  pts: number;
  av: number;
  age: number;
  pos: string;
  secondary: boolean;
}
export interface Rotation {
  byPos: Record<string, RotationSlot[]>;
  benched: { playerId: string; playerName: string; av: number }[];
  score: number;
}

/**
 * Everything the rotation and dimension math needs to know about a SEASON,
 * behind one injectable surface.
 *
 * These functions used to read the 2026-27 globals directly, which meant they
 * could only ever describe the current season — and that is why the projection
 * model could be feature-selected against ten seasons but only ever CALIBRATED
 * against one. Fitting three coefficients on thirty rows left the continuity
 * slope swinging 74% of its own size when a single team was held out.
 *
 * The default is the live season and is exactly the previous behavior, so
 * nothing about the shipped board changes. Calibration passes a historical
 * season built from player-stats-history.json and gets features out of the
 * SAME code path — not a reimplementation that might quietly disagree.
 */
export interface SeasonCtx {
  salary: (c: Contract) => number;
  av: (c: Contract) => number;
  minutes: (c: Contract, av: number) => number;
  positions: (playerId: string) => string[];
  shares: (playerId: string) => Record<string, number> | undefined;
  age: (playerId: string) => number;
  dims: (c: Contract) => PlayerDims;
}

/** The live 2026-27 season — the default for every caller in the app. */
export const CURRENT_SEASON: SeasonCtx = {
  salary: (c) => currentSalary(c),
  av: (c) => adjustedAv(c),
  minutes: (c, av) => projectedMinutes(c.playerId, impactEntry(c).mp ?? 0, av),
  positions: (id) => eligiblePositions(id),
  shares: (id) => POSITION_SHARES_2026[id],
  age: (id) => ageOf(id),
  dims: (c) => playerDims(c),
};

/**
 * Position-aware rotation allocation — the team's minutes budget, but split
 * five ways. Each on-court spot has {@link POS_MINUTES} to give; the best
 * players earn them first (each up to his availability-aware projected role) at
 * his primary spot, spilling to a secondary spot only once his primary is full.
 * When a spot is stacked, the surplus benches; when a spot is thin, its minutes
 * go unfilled at replacement level (0). That's why a trade now respects
 * POSITION: acquiring a center for a team that already has an All-NBA center
 * mostly benches one of them, while the same center fills an empty middle for a
 * team that needs one. Each player's projection carries the real-age aging
 * nudge. Returns the full per-spot allocation (for the depth chart) plus the
 * summed score.
 */
export function allocateRotation(roster: Contract[], ctx: SeasonCtx = CURRENT_SEASON): Rotation {
  const players = roster
    .filter((c) => ctx.salary(c) > 0 && !c.deadMoney)
    .map((c) => {
      const av = ctx.av(c);
      const elig = ctx.positions(c.playerId);
      // How he actually split his minutes across those spots (play-by-play
      // shares), so a real combo guard plays some 1 and some 2 rather than being
      // pinned to one position. Falls back to all-primary when unmeasured.
      const rawShares = ctx.shares(c.playerId);
      const shares = elig.map((pos, i) => (rawShares?.[pos] ?? (i === 0 ? 100 : 0)));
      const shareSum = shares.reduce((s, x) => s + x, 0) || 1;
      return {
        id: c.playerId,
        name: c.playerName,
        pts: (av - 50) * 0.268,
        av,
        age: ctx.age(c.playerId),
        mp: ctx.minutes(c, av),
        elig,
        weights: shares.map((s) => s / shareSum),
      };
    })
    .filter((p) => p.mp > 0)
    .sort((a, b) => b.pts - a.pts); // best players earn scarce minutes first

  const cap: Record<string, number> = {};
  const byPos: Record<string, RotationSlot[]> = {};
  for (const pos of ROTATION_POSITIONS) { cap[pos] = POS_MINUTES; byPos[pos] = []; }
  const lockedOut: (typeof players)[number][] = [];
  let weighted = 0;

  for (const p of players) {
    let remain = p.mp;
    let placed = false;
    const primary = p.elig[0];
    const put = (pos: string, take: number) => {
      if (take <= 0.5) return;
      cap[pos] -= take;
      remain -= take;
      weighted += p.pts * take;
      // A player can land at the same spot twice — a partial Pass-1 placement, then
      // a Pass-2 spillback when his other eligible spot is full. Merge into his
      // existing slot so he isn't listed (or keyed) twice at one position.
      const existing = byPos[pos]!.find((s) => s.playerId === p.id);
      if (existing) existing.minutes += take;
      else byPos[pos]!.push({ playerId: p.id, playerName: p.name, minutes: take, pts: p.pts, av: p.av, age: p.age, pos, secondary: pos !== primary });
      placed = true;
    };
    // Pass 1 — distribute his minutes across his spots the way he ACTUALLY plays
    // them (a 54/44 combo guard gets 54% at the 2, 44% at the 3), capped by each
    // spot's remaining budget.
    p.elig.forEach((pos, i) => {
      if (cap[pos] == null) return;
      put(pos, Math.min(p.mp * p.weights[i]!, cap[pos]!, remain));
    });
    // Pass 2 — whatever couldn't fit (a spot was full, or he's behind a bigger
    // star at his position) spills to his open eligible spots, most room first,
    // so a Curry behind Luka slides to a full start at the 2 instead of scraps.
    while (remain > 0.5) {
      let bestPos: string | null = null;
      let bestTake = 0;
      for (const pos of p.elig) {
        if (cap[pos] == null) continue;
        const take = Math.min(remain, cap[pos]!);
        if (take > bestTake + 1e-6) { bestTake = take; bestPos = pos; }
      }
      if (!bestPos || bestTake <= 0.5) break;
      put(bestPos, bestTake);
    }
    if (!placed) lockedOut.push(p);
  }
  // Fairness pass — nobody sits at zero while a strictly worse player holds
  // minutes at a spot he can play. Locked-out players (best first) reclaim a
  // rotation role from the lowest-value holders at their eligible spots; a
  // holder squeezed to nothing takes the bench seat instead.
  for (const b of lockedOut) {
    let need = Math.min(b.mp, 30 * HEALTHY_GAMES);
    while (need > 0.5) {
      let victimPos: string | null = null;
      let victim: RotationSlot | null = null;
      for (const pos of b.elig) {
        for (const s of byPos[pos] ?? []) {
          if (s.playerId === b.id || s.pts + 0.05 >= b.pts || s.minutes <= 0.5) continue;
          if (!victim || s.pts < victim.pts) {
            victim = s;
            victimPos = pos;
          }
        }
      }
      if (!victim || !victimPos) break;
      const take = Math.min(need, victim.minutes);
      victim.minutes -= take;
      need -= take;
      weighted += (b.pts - victim.pts) * take;
      const existing = byPos[victimPos]!.find((s) => s.playerId === b.id);
      if (existing) existing.minutes += take;
      else
        byPos[victimPos]!.push({
          playerId: b.id,
          playerName: b.name,
          minutes: take,
          pts: b.pts,
          av: b.av,
          age: b.age,
          pos: victimPos,
          secondary: victimPos !== b.elig[0],
        });
    }
  }
  for (const pos of ROTATION_POSITIONS) {
    byPos[pos] = byPos[pos]!.filter((s) => s.minutes > 0.5);
    byPos[pos]!.sort((a, b) => b.minutes - a.minutes);
  }
  // The bench is whoever ended up holding nothing anywhere.
  const held = new Set<string>();
  for (const pos of ROTATION_POSITIONS) for (const s of byPos[pos]!) held.add(s.playerId);
  const benchedOut = players
    .filter((p) => !held.has(p.id))
    .map((p) => ({ playerId: p.id, playerName: p.name, av: p.av }));
  // Minutes-weighted average impact/100 over the full team budget; any spot left
  // unfilled counts as replacement-level (0), so positional holes drag the team.
  return { byPos, benched: benchedOut, score: weighted / TEAM_MINUTES };
}

/** The team's rotation "score" in impact points/100 — see {@link allocateRotation}. */
export function rosterScore(roster: Contract[]): number {
  return allocateRotation(roster).score;
}

/* ------------------------- FIT ENGINE (dimensions) ------------------------- */
// The talent spine (rosterScore, above) says how good the players are. The fit
// engine says how well they go TOGETHER — spacing, shot-creation load, a real
// playmaker, two-way balance, and defensive pairings (a rim protector next to a
// switchable stopper is worth more than the sum of the two). It reads eight
// per-player dimensions derived from real box stats and returns a bounded
// net-rating adjustment, so fit refines a projection without ever dominating it.

const fitClamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(x) ? x : lo));
const LEAGUE_DIMS: PlayerDims = { off: 50, def: 50, play: 42, reb: 45, space: 46, rim: 32, perd: 48, usg: 16 };

/** The eight-dimension profile for a player (real where measured, impact-scaled
 * fallback otherwise). */
export function playerDims(c: Contract): PlayerDims {
  const d = PLAYER_DIMENSIONS_2026[c.playerId];
  if (d) return d;
  // Rookies have no measured profile — use the projected archetype dimensions
  // (a rim-running big reads high reb/rim, a shooter high space) with usage
  // estimated from his scoring/playmaking read.
  const rk = PROJECTED_PLAYERS_2026[c.playerId];
  if (rk) {
    const usg = fitClamp(Math.round(15 + (rk.dims.off - 50) * 0.12 + (rk.dims.play - 50) * 0.08), 8, 28);
    return { ...rk.dims, usg };
  }
  const base = 50 + (impactEntry(c).av - 50) * 0.55;
  return { off: base, def: base, play: 40, reb: 45, space: 45, rim: 30, perd: 48, usg: 16 };
}

export interface TeamDimensions {
  off: number; def: number; play: number; reb: number; space: number; rim: number; perd: number;
  spacers: number; nonShooters: number; alphas: number; glue: number;
  defCore: number; hasCreator: boolean; hasPlaymaker: boolean;
}

/** Minutes-weighted team dimensions from the projected rotation, plus the fit
 * signals (spacers, ball-dominant alphas, glue guys, defensive core). */
export function teamDimensions(roster: Contract[], ctx: SeasonCtx = CURRENT_SEASON): TeamDimensions {
  const rot = allocateRotation(roster, ctx);
  const byId = new Map(roster.map((c) => [c.playerId, c]));
  const perPlayer = new Map<string, number>();
  for (const pos of ROTATION_POSITIONS) for (const s of rot.byPos[pos]!) perPlayer.set(s.playerId, (perPlayer.get(s.playerId) ?? 0) + s.minutes);

  let total = 0;
  const acc = { off: 0, def: 0, play: 0, reb: 0, space: 0, perd: 0 };
  const people: { d: PlayerDims; min: number }[] = [];
  for (const [id, min] of perPlayer) {
    const c = byId.get(id);
    const d = c ? ctx.dims(c) : LEAGUE_DIMS;
    total += min;
    people.push({ d, min });
    acc.off += min * d.off; acc.def += min * d.def; acc.play += min * d.play;
    acc.reb += min * d.reb; acc.space += min * d.space; acc.perd += min * d.perd;
  }
  total = total || 1;
  // Rim protection is anchored by the best rim protector who plays real minutes,
  // not the roster average — one center protects the paint for everyone.
  const rimmers = people.filter((p) => p.min >= 900).map((p) => p.d.rim).sort((a, b) => b - a);
  const rim = rimmers.length ? fitClamp(rimmers[0]! * 0.85 + (rimmers[1] ?? 0) * 0.15, 0, 100) : 32;

  const key = people.filter((p) => p.min >= 1000);
  const spacers = key.filter((p) => p.d.space >= 68).length;
  const nonShooters = key.filter((p) => p.d.space < 30 && p.d.usg > 20).length;
  const alphas = key.filter((p) => p.d.usg >= 27).length;
  const glue = key.filter((p) => p.d.usg < 19 && (p.d.def >= 60 || p.d.play >= 58 || p.d.reb >= 58)).length;
  // Defensive CORE — the combined above-average defense of a team's two best
  // defenders (interior + perimeter both count). This is the AD-and-Draymond
  // signal: two real defenders together switch, help, and recover.
  const defTop = key
    .map((p) => Math.max(0, p.d.def - 55) + Math.max(0, p.d.rim - 68) * 0.4 + Math.max(0, p.d.perd - 70) * 0.3)
    .sort((a, b) => b - a);
  const defCore = (defTop[0] ?? 0) + (defTop[1] ?? 0);
  const hasCreator = key.some((p) => p.d.usg >= 28 || p.d.off >= 80);
  const hasPlaymaker = key.some((p) => p.d.play >= 66);

  return {
    off: acc.off / total, def: acc.def / total, play: acc.play / total, reb: acc.reb / total,
    space: acc.space / total, perd: acc.perd / total, rim,
    spacers, nonShooters, alphas, glue, defCore, hasCreator, hasPlaymaker,
  };
}

export interface TeamFit { nrtg: number; dims: TeamDimensions; notes: { label: string; nrtg: number }[]; }

/** A BOUNDED net-rating fit adjustment (≈ ±6) layered on top of the talent
 * projection: how well a roster's parts complement each other. */
export function teamFit(roster: Contract[], ctx: SeasonCtx = CURRENT_SEASON): TeamFit {
  const D = teamDimensions(roster, ctx);
  const notes: { label: string; nrtg: number }[] = [];
  const add = (label: string, v: number) => { if (Math.abs(v) >= 0.15) notes.push({ label, nrtg: Math.round(v * 10) / 10 }); return v; };
  let fit = 0;

  let sp = fitClamp((D.space - 49) / 10, -2, 1.8);
  if (D.nonShooters >= 2) sp -= fitClamp((D.nonShooters - 1) * 0.7, 0, 2);
  if (D.spacers >= 2 && D.hasCreator) sp += 0.7;
  fit += add("Spacing", sp);

  let df = fitClamp((D.def - 50) / 10, -2, 2);
  if (D.rim >= 78) df += 0.8; else if (D.rim < 38) df -= 0.9;
  fit += add("Defense", df);

  fit += add("Defensive core", fitClamp(D.defCore / 16, 0, 2.2));

  if (D.alphas >= 4) fit += add("Ball-dominance overload", -fitClamp((D.alphas - 3) * 0.8, 0, 2.4));
  else if (D.alphas === 0) fit += add("No shot creation", -0.6);

  if (D.play < 45) fit += add("Thin playmaking", -fitClamp((45 - D.play) * 0.08, 0, 1.6));
  else if (D.play > 66) fit += add("Elite hub", 0.6);

  if (D.off >= 56 && D.def >= 56) fit += add("Two-way balance", 1.2);
  else if (D.off >= 52 && D.def >= 52) fit += add("Balanced", 0.5);

  fit += add("Connectors", fitClamp(D.glue * 0.28, 0, 1.1));

  return { nrtg: fitClamp(fit, -6, 6), dims: D, notes };
}

/**
 * How much a candidate player would improve a team's FIT (net-rating points) if
 * added — the teamFit delta from slotting his real dimensions into the rotation,
 * plus the single fit note that improves most (spacing, defensive core, …). For
 * the free-agent "suggested signings" UI: a real complementarity read, not just
 * impact + position. Pass the candidate's contract row (any team — it's moved
 * onto `team` here) and the live league contracts.
 */
export function fitGainOf(candidate: Contract, team: string, contracts: Contract[]): { fitGain: number; topReason?: string } {
  const teamRoster = contracts.filter((c) => c.teamId === team && c.playerId !== candidate.playerId);
  const before = teamFit(teamRoster);
  const after = teamFit([...teamRoster, { ...candidate, teamId: team }]);
  const beforeMap = new Map(before.notes.map((n) => [n.label, n.nrtg]));
  let topReason: string | undefined;
  let topDelta = 0.3;
  for (const n of after.notes) {
    const d = n.nrtg - (beforeMap.get(n.label) ?? 0);
    if (d > topDelta) { topDelta = d; topReason = n.label; }
  }
  return { fitGain: Math.round((after.nrtg - before.nrtg) * 10) / 10, topReason };
}

/** Letter grade for a 0-100 team dimension (a generous curve — minute-weighted
 * team averages dilute toward the middle even for great rosters). */
export function dimensionGrade(x: number): string {
  const t: [number, string][] = [[80, "A+"], [74, "A"], [68, "A-"], [62, "B+"], [57, "B"], [52, "B-"], [47, "C+"], [42, "C"], [37, "C-"], [32, "D+"], [27, "D"], [0, "F"]];
  for (const [lo, g] of t) if (x >= lo) return g;
  return "F";
}

/** The model's own net-rating read on a roster: talent (position-aware rotation
 * of impact + real-age aging + real-injury availability) plus the bounded fit
 * adjustment, calibrated straight to actual net ratings (R²=0.75). */
/**
 * League-wide mean and spread of each projection feature, measured on the REAL
 * rosters and then held fixed.
 *
 * Fixed on purpose. If the reference moved with the board, staging one trade
 * would re-standardize all thirty teams and nudge every projection in the
 * league — the delta would stop meaning "what this move did".
 */
let _featureNorm: { talent: { m: number; sd: number }; perd: { m: number; sd: number } } | null = null;
function featureNorm() {
  if (!_featureNorm) {
    const talent: number[] = [];
    const perd: number[] = [];
    for (const t of TEAM_IDS) {
      const r = BASE_CONTRACTS.filter((c) => c.teamId === t && !c.deadMoney);
      talent.push(rosterScore(r));
      perd.push(teamDimensions(r).perd);
    }
    const stat = (v: number[]) => {
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      return { m, sd: Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length) || 1 };
    };
    _featureNorm = { talent: stat(talent), perd: stat(perd) };
  }
  return _featureNorm;
}

/**
 * A roster's projected net rating: talent, plus perimeter defense, in standard
 * deviations, scaled so the league's spread matches what real net ratings do.
 *
 * The team-fit term this replaces was measured as noise across 240 team-seasons
 * — +0.003 CV-RMSE against talent alone, a 95% interval straddling zero, and a
 * slope that swung 120% of its own size depending on which season was held out.
 * It stays in the product as EXPLANATION (the fit notes on the board are a real
 * read on a roster) and is out of the PREDICTION. Perimeter defense is the one
 * dimension that survived out-of-sample; spacing, team defense and defensive
 * core did not, and bundling them together is what hid it.
 *
 * Both inputs are smooth functions of the rotation, so a trade always moves the
 * number in proportion to what it actually changed. The old fit stack was built
 * from clamps and thresholds, so a real roster change could move it by nothing
 * — or trip a boundary and jump.
 */
/** The most a structural hole may move a team, in net rating (≈2 wins). */
export const NEED_CAP_NRTG = 1.0;

export interface NeedNote { label: string; nrtg: number }

/**
 * STRUCTURAL HOLES — the part of roster construction that ten seasons of real
 * teams cannot teach us.
 *
 * Every candidate need/balance feature tested flat against 240 team-seasons
 * (rim, rim², spacing, imbalance, star concentration: all within ±0.03 CV-RMSE
 * of talent+perd). That is not evidence that need is fake. It is evidence of
 * RESTRICTED RANGE: real front offices employ a competent center and do not
 * roster four ball-dominant scorers, so history contains almost no examples of
 * the holes this product's users open every time they build a lineup.
 *
 * So the term is written to be ~0 for a well-constructed roster and negative
 * only for a broken one. That keeps it accuracy-neutral where history can grade
 * it, and lets it speak where history is silent. Thresholds sit at the tail of
 * the measured live distribution, not at round numbers:
 *
 *   ball-dominance   alphas>=3 in 7% of real team-seasons (live: PHI 4, POR 3)
 *   spacing          nonShooters>=2 in 4% of real team-seasons (live: none)
 *   rim protection   deliberately narrow — see below
 *
 * hasCreator and hasPlaymaker are deliberately NOT used: they are false for 31%
 * and 87% of real teams, so they describe the league, not a defect.
 *
 * RIM PROTECTION IS THE EXCEPTION, and it is worth knowing why. Swept across
 * every hinge from 52 down to 34, a rim penalty is either harmful (start 52:
 * fires on 42% of real teams, +0.031 CV-RMSE, and a NEGATIVE fitted coefficient
 * — history says the teams it punishes did better) or, once tight enough to be
 * safe, indistinguishable from having no rim term at all. There is no setting
 * where it earns its keep. The reason is basketball, not noise: modern teams
 * trade rim protection for spacing ON PURPOSE, and rosterScore already prices
 * the players who make that trade work. So this fires only where a roster has
 * essentially nobody to guard the paint, well below any real team's floor.
 *
 * Penalties only. leagueStandings re-centers every team by a common offset, so
 * the league still sums to its fixed total and a clean roster gains exactly what
 * the broken ones give up — the term is zero-sum by construction, not by fiat.
 */
export function rosterNeed(D: TeamDimensions): { nrtg: number; notes: NeedNote[] } {
  const notes: NeedNote[] = [];
  const add = (label: string, v: number) => { if (v <= -0.05) notes.push({ label, nrtg: Math.round(v * 100) / 100 }); return v; };
  let v = 0;
  // An unguarded paint that bought NOTHING. One competent center covers the rim
  // for a whole team, which is why teamDimensions takes rim as a MAX and not a
  // mean. But a bare rim is only a defect when the roster has no spacing to show
  // for it: New York at rim 33 with 77.9 spacing is running a scheme, Brooklyn at
  // rim 32 with 55.4 is simply undermanned. Multiplying the two shortfalls is
  // what makes this survive the historical panel at all — see above.
  v += add(
    "Unprotected rim, no spacing for it",
    -1.4 * fitClamp((46 - D.rim) / 16, 0, 1) * fitClamp((62 - D.space) / 12, 0, 1),
  );
  // Shot creation cannot be shared five ways. Two high-usage scorers coexist
  // routinely; the third and fourth are taking possessions off each other.
  v += add("Too many high-usage scorers", -0.35 * Math.max(0, D.alphas - 2));
  // Non-shooters who still need the ball collapse the floor for everyone else.
  v += add("Floor spacing collapses", -0.4 * Math.max(0, D.nonShooters - 1));
  return { nrtg: fitClamp(v, -NEED_CAP_NRTG, NEED_CAP_NRTG), notes };
}

function modelNrtg(roster: Contract[], ctx: SeasonCtx = CURRENT_SEASON): number {
  const cal = TEAM_CALIBRATION;
  const n = featureNorm();
  const D = teamDimensions(roster, ctx);
  const zTalent = (allocateRotation(roster, ctx).score - n.talent.m) / n.talent.sd;
  const zPerd = (D.perd - n.perd.m) / n.perd.sd;
  return cal.nrtgSpread * (cal.talentZ * zTalent + cal.perdZ * zPerd) + rosterNeed(D).nrtg;
}
export const SEASON_GAMES = 82;
/** Every game produces exactly one win, so the 30 teams share a fixed 1,230. */
export const LEAGUE_WINS = (30 * SEASON_GAMES) / 2;

// Real-valued expected wins from net rating — the SAME linear calibration, but
// bounded to a full 0..82 season instead of clamped to 12..73. A normal roster
// still lands in its usual range; only a fantasy superteam approaches 82-0 (or a
// gutted one 0-82). Integer rounding is done leaguewide (apportionWins), never
// per team.
function rawWins(nrtg: number): number {
  return Math.max(0, Math.min(SEASON_GAMES, TEAM_CALIBRATION.winsIntercept + TEAM_CALIBRATION.winsPerNrtg * nrtg));
}

// Round real-valued team wins to integers that sum to EXACTLY `total`
// (largest-remainder / Hamilton apportionment), bounded 0..82. This is what
// keeps the standings adding up — no half-wins, no ties, always 1,230 total.
function apportionWins(raw: number[], total: number): number[] {
  const res = raw.map((w) => Math.floor(w));
  let rem = Math.round(total - res.reduce((a, b) => a + b, 0));
  const byFrac = raw.map((w, i) => ({ i, frac: w - Math.floor(w) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; rem > 0 && k < byFrac.length; k++) {
    if (res[byFrac[k]!.i]! < SEASON_GAMES) { res[byFrac[k]!.i]!++; rem--; }
  }
  for (let k = byFrac.length - 1; rem < 0 && k >= 0; k--) {
    if (res[byFrac[k]!.i]! > 0) { res[byFrac[k]!.i]!--; rem++; }
  }
  return res;
}

// Base leaguewide net-rating total, computed lazily (not at module load —
// modelNrtg's dependency chain uses consts declared further down the file, so
// eager evaluation would hit the temporal dead zone).
let _baseTotalNrtg: number | null = null;
function baseTotalNrtg(): number {
  if (_baseTotalNrtg === null) {
    _baseTotalNrtg = TEAM_IDS.reduce(
      (s, t) => s + modelNrtg(BASE_CONTRACTS.filter((c) => c.teamId === t)),
      0,
    );
  }
  return _baseTotalNrtg;
}

// League standings: each team's re-centered net rating + integer wins that sum
// to EXACTLY 1,230. Wins are ZERO-SUM — the league plays a fixed 1,230 games
// however talent is spread — so after moves we re-center every team's net rating
// by one offset that restores the base leaguewide total (a team that improves
// pulls the field down to compensate; signing an unsigned free agent can't
// manufacture leaguewide wins), then apportion to integers. So improving your
// team by N wins takes exactly N from the rest of the league. Memoized by the
// contracts reference.
let _standingsCache: { ref: Contract[]; standings: Record<string, { nrtg: number; wins: number }> } | null = null;
function leagueStandings(liveContracts: Contract[]): Record<string, { nrtg: number; wins: number }> {
  if (_standingsCache && _standingsCache.ref === liveContracts) return _standingsCache.standings;
  const raw = TEAM_IDS.map((t) => modelNrtg(liveContracts.filter((c) => c.teamId === t)));
  const offset = (baseTotalNrtg() - raw.reduce((a, b) => a + b, 0)) / TEAM_IDS.length;
  const nrtgs = raw.map((n) => n + offset);
  const wins = apportionWins(nrtgs.map(rawWins), LEAGUE_WINS);
  const standings: Record<string, { nrtg: number; wins: number }> = {};
  TEAM_IDS.forEach((t, i) => {
    // `+ 0` collapses IEEE negative zero: a team that rounds to -0.04 comes out
    // of Math.round as -0, which prints as "-0.0" on the team page and, once the
    // strength snapshot round-trips through JSON (where -0 serializes as 0),
    // fails the identity check against its own cached baseline.
    standings[t] = { nrtg: Math.round(nrtgs[i]! * 10) / 10 + 0, wins: wins[i]! };
  });
  _standingsCache = { ref: liveContracts, standings };
  return standings;
}

/**
 * Projected net rating + record for a team — the MODEL'S OWN read on the current
 * roster (rotation talent + perimeter defense + structural need, calibrated to
 * real net ratings), not anchored to any outside consensus. The baseline
 * reflects everything the model knows: real injuries (a torn ACL drops a star's
 * minutes), the position-aware rotation, real-age aging, and any structural hole
 * the roster carries. With no moves the live roster equals the base roster, so
 * the delta is exactly zero — no drift. A current-roster projection, NOT a
 * full-season forecast (no coaching or playoff translation).
 */
export function teamProjection(team: string, liveContracts: Contract[]): TeamProjection | undefined {
  if (!TEAM_STRENGTH_2026[team]) return undefined;
  // Both records come from the leaguewide apportionment, so base and projection
  // each sum to exactly 1,230 and the delta across all teams sums to 0 — improve
  // one team and the field gives back exactly that many wins.
  const base = leagueStandings(BASE_CONTRACTS)[team]!;
  const proj = leagueStandings(liveContracts)[team]!;
  return {
    baseNrtg: base.nrtg,
    baseWins: base.wins,
    projNrtg: proj.nrtg,
    projWins: proj.wins,
    deltaNrtg: Math.round((proj.nrtg - base.nrtg) * 10) / 10,
    deltaWins: proj.wins - base.wins,
  };
}

/* ------------------------------ THE SEASON SO FAR ------------------------------ */

/**
 * Each team's rating for the games LEFT: the board's projection (the model's
 * read on the roster) updated by the 2026-27 results to date. The prior SD is
 * the model's own measured error (TEAM_CALIBRATION.cvRmseNrtg) and a game's is
 * GAME_MODEL.marginSd, so how far October moves a team is arithmetic, not a
 * dial: at 3.5 and 14.0 the projection is worth about 16 games.
 *
 * A staged move shifts a team by exactly what it changes in the projection,
 * not by the posterior's shrunken share of it: a trade changes who plays the
 * remaining games in full, whatever the record says about the old roster.
 */
/** The projection's measured error (3.512 on the Oct rebaseline). */
const PRIOR_SD = TEAM_CALIBRATION.cvRmseNrtg ?? 3.5;

/** Each team's projection on PRESEASON player values — today's roster and
 * injuries, but no 2026-27 box scores. The simulator's prior: the results
 * are its evidence, and they can only be counted once. */
let _preseasonNrtg: Record<string, number> | null = null;
function preseasonNrtg(): Record<string, number> {
  if (!_preseasonNrtg) {
    _inSeason = false;
    try {
      _preseasonNrtg = Object.fromEntries(TEAM_IDS.map((t) => [t, modelNrtg(BASE_CONTRACTS.filter((c) => c.teamId === t))]));
    } finally {
      _inSeason = true;
    }
  }
  return _preseasonNrtg;
}

export function seasonRatings(liveContracts: Contract[]): SimTeam[] {
  const base = leagueStandings(BASE_CONTRACTS);
  const live = liveContracts === BASE_CONTRACTS ? base : leagueStandings(liveContracts);
  const prior = preseasonNrtg();
  const priorSd = PRIOR_SD;
  return TEAM_IDS.map((t) => {
    const obs = SEASON_2027.ratings[t];
    const games = obs ? obs.w + obs.l : 0;
    const post = posteriorRating(prior[t]!, priorSd, obs?.nrtgAdj ?? 0, games, GAME_MODEL.marginSd);
    return {
      id: t,
      conference: teamMeta(t).conference as "East" | "West",
      rating: post.mean + (live[t]!.nrtg - base[t]!.nrtg),
      ratingSd: post.sd,
      playoffAdj: seasonAvailability(liveContracts)[t]!.playoffAdj,
    };
  });
}

/* ---------------------------- WHO PLAYS, AND WHEN ---------------------------- */
//
// A team's rating above is its roster for the rest of the season, and an
// injured player is in it for the share of the games he is expected to play.
// Oklahoma City on Nov 20: Chet Holmgren out about 23 of 67 and Jalen Williams
// about 52. The rating credited the Thunder with two thirds of Holmgren and a
// fifth of Williams in every game: too much tonight, when neither plays, and
// too little in April, when both do. Season win totals come out about the
// same either way. Playoff and title odds do not, because a series is played
// by the April roster and was being simulated with the season's average.
//
// So each stretch of a team's remaining games gets the roster that is
// expected to play it, and the playoffs get the roster expected back by then.
// Two limits, on purpose. The adjustments are centered: over a team's
// remaining games they average zero, so this moves points between dates and
// adds none, and what the injury report is worth in total stays what the
// projection already said. And an absence shorter than MIN_STRETCH games
// stays averaged; a day-to-day ankle is noise, not a schedule.
//
// It cannot be tested against past seasons the way the rating can: there is
// no archive of what each injury report said on each day. It is arithmetic
// about who is on the floor, and seasonAvailability.test.ts re-measures what
// it changes on every run.

/** An absence has to run at least this many games to get its own stretch. */
const MIN_STRETCH = 3;

export interface TeamAvailability {
  /** The team's remaining games in order, split wherever someone comes back.
   * `adj` is the rating for that stretch against the rest-of-season average. */
  stretches: { games: number; out: string[]; adj: number }[];
  /** The same, for the roster expected once the regular season ends. */
  playoffAdj: number;
  /** The game-weighted mean of the stretches before centering: how far the
   * averaged rating was from the average of the dated ones. */
  rawMean: number;
}

/** Games a player is expected to miss of the `gamesLeft` his team has. Read off
 * the same availability the projection uses, so the two can't differ, and as a
 * share: the injury report counts one number of games left for the league (51
 * on Dec 23, 2026) and a team can have 53. Counted as games, a player out for
 * the season came back for the last two and for the playoffs. */
function gamesOutFromToday(playerId: string, gamesLeft: number): number {
  if (DATA_AS_OF < CALENDAR.openingNight) return 0;
  return Math.round((1 - projectedGames(playerId) / HEALTHY_GAMES) * gamesLeft);
}

function availabilityOf(roster: Contract[], gamesLeft: number): TeamAvailability {
  const flat: TeamAvailability = { stretches: [{ games: gamesLeft, out: [], adj: 0 }], playoffAdj: 0, rawMean: 0 };
  if (gamesLeft <= 0) return { ...flat, stretches: [] };
  const live = roster.filter((c) => !c.deadMoney && currentSalary(c) > 0);
  const away = new Map<string, number>();
  for (const c of live) {
    const n = Math.min(gamesLeft, gamesOutFromToday(c.playerId, gamesLeft));
    if (n >= MIN_STRETCH) away.set(c.playerId, n);
  }
  if (!away.size) return flat;

  // The roster with `out` sitting and everyone else who is on a timeline
  // healthy. Players with no timeline keep the minutes they have.
  const ratingWith = (out: Set<string>) =>
    modelNrtg(roster, {
      ...CURRENT_SEASON,
      minutes: (c, av) =>
        out.has(c.playerId)
          ? 0
          : away.has(c.playerId)
            ? projectedMinutes(c.playerId, impactEntry(c).mp ?? 0, av, HEALTHY_GAMES)
            : CURRENT_SEASON.minutes(c, av),
    });
  const average = modelNrtg(roster);
  const cuts = [...new Set([...away.values()].filter((n) => n < gamesLeft))].sort((a, b) => a - b);
  const bounds = [0, ...cuts, gamesLeft];
  const raw = bounds.slice(0, -1).map((from, k) => {
    const out = [...away].filter(([, n]) => n > from).map(([id]) => id);
    return { games: bounds[k + 1]! - from, out, adj: ratingWith(new Set(out)) - average };
  });
  const rawMean = raw.reduce((s, x) => s + x.adj * x.games, 0) / gamesLeft;
  // April: only the players out for all of what is left are still out.
  const gone = [...away].filter(([, n]) => n >= gamesLeft).map(([id]) => id);
  const last = raw[raw.length - 1]!;
  const aprilRaw = last.out.length === gone.length ? last.adj : ratingWith(new Set(gone)) - average;
  return {
    stretches: raw.map((x) => ({ ...x, adj: x.adj - rawMean })),
    playoffAdj: aprilRaw - rawMean,
    rawMean,
  };
}

/** Games each team has left, in the order it plays them. */
function remainingByTeam(): Record<string, number> {
  const left: Record<string, number> = Object.fromEntries(TEAM_IDS.map((t) => [t, 0]));
  for (const g of SEASON_2027.games) {
    if (g.homePts != null && g.awayPts != null) continue;
    if (g.home in left) left[g.home]!++;
    if (g.away in left) left[g.away]!++;
  }
  return left;
}

// A team's availability depends on its roster and nothing else, so a session
// that changes two rosters recomputes two teams.
const _availability = new Map<string, TeamAvailability>();
let _availabilityFor: { ref: Contract[]; byTeam: Record<string, TeamAvailability> } | null = null;

/** Every team's stretches for the games left, on the roster given. */
export function seasonAvailability(liveContracts: Contract[]): Record<string, TeamAvailability> {
  if (_availabilityFor?.ref === liveContracts) return _availabilityFor.byTeam;
  const left = remainingByTeam();
  const byTeam = Object.fromEntries(
    TEAM_IDS.map((t) => {
      const roster = liveContracts.filter((c) => c.teamId === t);
      const key = `${t}|${left[t]}|${roster.map((c) => `${c.playerId}${c.deadMoney ? "x" : ""}`).sort().join(",")}`;
      let a = _availability.get(key);
      if (!a) _availability.set(key, (a = availabilityOf(roster, left[t]!)));
      return [t, a];
    }),
  );
  _availabilityFor = { ref: liveContracts, byTeam };
  return byTeam;
}

/** The schedule with each unplayed game marked for who is out that night. */
function datedSchedule(liveContracts: Contract[]): SimGame[] {
  const avail = seasonAvailability(liveContracts);
  const played: Record<string, number> = {};
  const adjAt = (team: string): number => {
    const k = (played[team] = (played[team] ?? 0) + 1) - 1;
    let seen = 0;
    for (const s of avail[team]?.stretches ?? []) {
      seen += s.games;
      if (k < seen) return s.adj;
    }
    return 0;
  };
  // Stretches count games in the order they are played.
  const order = SEASON_2027.games
    .map((g, i) => ({ g, i }))
    .filter(({ g }) => g.homePts == null || g.awayPts == null)
    .sort((a, b) => a.g.date.localeCompare(b.g.date) || a.i - b.i);
  const adj = new Map<number, { homeAdj: number; awayAdj: number }>();
  for (const { g, i } of order) adj.set(i, { homeAdj: adjAt(g.home), awayAdj: adjAt(g.away) });
  return SEASON_2027.games.map((g, i) => (adj.has(i) ? { ...g, ...adj.get(i)! } : g));
}

/**
 * The schedule with each game marked for who played the night before. It
 * costs a team 2.6 points (REST_MODEL). The adjustment is against the usual
 * night, because home court and the ratings were both measured with
 * back-to-backs in them: a rested team is a little above it.
 */
export function restedSchedule(games: SimGame[], dates: { date: string }[] = SEASON_2027.games): SimGame[] {
  const nights = new Map<string, Set<number>>(TEAM_IDS.map((t) => [t, new Set<number>()]));
  const dayOf = (i: number) => Date.parse(`${dates[i]!.date}T00:00:00Z`) / 864e5;
  games.forEach((g, i) => {
    nights.get(g.home)?.add(dayOf(i));
    nights.get(g.away)?.add(dayOf(i));
  });
  const cost = (team: string, i: number, usual: number) =>
    REST_MODEL.backToBack * (usual - (nights.get(team)?.has(dayOf(i) - 1) ? 1 : 0));
  return games.map((g, i) =>
    g.homePts != null && g.awayPts != null
      ? g
      : {
          ...g,
          homeAdj: (g.homeAdj ?? 0) + cost(g.home, i, REST_MODEL.share.home),
          awayAdj: (g.awayAdj ?? 0) + cost(g.away, i, REST_MODEL.share.road),
        },
  );
}

/** The prior's weight in games (≈16), for the page's explanation. */
export const PRIOR_WEIGHT_GAMES = Math.round((GAME_MODEL.marginSd * GAME_MODEL.marginSd) / (PRIOR_SD * PRIOR_SD));

/** The rest of 2026-27, simulated — records so far, projected finish, and
 * playoff and title odds. Same seed every call, so a staged move's change in
 * odds is the move's and not the dice's (common random numbers). */
export function seasonOutlook(
  liveContracts: Contract[],
  sims = 5000,
  /** `averaged` plays every game on the rest-of-season rating, the way the
   * simulator did until Nov 20, 2026. It exists so the test can measure what
   * availability by date changes. */
  availability: "by_date" | "averaged" = "by_date",
): Record<string, TeamOutlook> {
  const byDate = availability === "by_date";
  const teams = seasonRatings(liveContracts);
  return simulateSeason(
    byDate ? teams : teams.map((t) => ({ ...t, playoffAdj: 0 })),
    restedSchedule(byDate ? datedSchedule(liveContracts) : SEASON_2027.games),
    { sims, hca: GAME_MODEL.hca, marginSd: GAME_MODEL.marginSd },
  );
}

/**
 * PLAYER IMPACT (≈100 = the league's best, ~0 = replacement level, negative =
 * a net-negative on-court player). Sourced from the HYBRID value-impact metric
 * (a RAPM × true-wins blend), linearly scaled so the league's best reads 100.
 * This is the number shown on every player chip, card, and finder result.
 */
/* --------------------------- VALUE MODEL (multi-year + accolades) --------------------------- */
// A player's value is built from his recent BODY OF WORK, not one aged or
// injury-shortened season: a minutes-and-recency-weighted three-year impact
// (2023-24 → 2025-26), blended with the current RAPM-anchored metric, then
// given a little credit for FACTUAL accolades (All-NBA, All-Defensive, MVP/DPOY,
// rings; see AWARD_CREDIT for how little and why). A gentle age decline keeps a
// 42-year-old honest.

const BPM_TO_AV = 3.6; // av ≈ 50 + 3.6·BPM (Jokić ~+13 → ~97, replacement −2 → ~43)

/**
 * His BPM for the games left: where he started the season (startingBpm), moved
 * by 2026-27 to date at the weight five past seasons say it deserves. The prior is worth
 * about a thousand minutes of this season's play
 * (scripts/calibrate-early-season.mjs: 8 to 39 games into 2021-22 → 2025-26,
 * against the rest of each season; it beat the prior alone in all five
 * seasons held out). So a 260-minute start is a fifth of his number, and
 * by midseason this season is most of it.
 *
 * How much a thousand is depends on which way he is going (priorMinutesAt):
 * a player ahead of his read mostly stays ahead, and one behind it mostly
 * comes back.
 *
 * Off (`_inSeason = false`) for the season simulator's prior only: BPM is
 * built to sum to the team's net rating, so a blended roster already carries
 * the record the simulator then adds again. See seasonRatings.
 */
let _inSeason = true;
function multiYearBpm(c: Contract): number {
  const start = startingBpm(c);
  const now = seasonSoFar(c.playerId, start);
  return now ? start * (1 - now.share) + now.bpm * now.share : start;
}

/** This season to date, and the share of his rating it has earned. */
function seasonSoFar(playerId: string, start: number): { bpm: number; mp: number; share: number } | undefined {
  const now = _inSeason ? PLAYER_STATS_2027[playerId] : undefined;
  if (!now?.mp || now.bpm == null || !Number.isFinite(now.bpm)) return undefined;
  const bpm = fitClamp(now.bpm, -12, 15);
  return { bpm, mp: now.mp, share: now.mp / (priorMinutesAt(playerId, bpm - start) + now.mp) };
}

/**
 * Where he starts the season, in BPM: 65% three seasons moved to his age now,
 * 35% the 2025-26 impact read (box score and on-court results together).
 *
 * Both are about last season and before, so this season counts against both.
 * Until Dec 30, 2026 the impact read was added after this season had been
 * blended in, under the label "this season", and a third of every rating
 * stood still from October on.
 */
const IMPACT_READ_SHARE = 0.35;
function startingBpm(c: Contract): number {
  return (1 - IMPACT_READ_SHARE) * preseasonBpm(c.playerId) + (IMPACT_READ_SHARE * (impactEntry(c).av - 50)) / BPM_TO_AV;
}

/** A rookie here is what he was in the back-test: on a rookie projection,
 * with no NBA season behind him. A returning veteran is also projected, and
 * is not one. */
function isRookie(playerId: string): boolean {
  if (!(playerId in ROOKIE_PROJECTIONS_2026)) return false;
  return !PLAYER_STATS_2026[playerId]?.mp && !Object.values(PLAYER_HISTORY[playerId] ?? {}).some((s) => s?.mp);
}

/**
 * The minutes of this season's play a player's preseason read is worth. A
 * veteran's is three NBA seasons and is worth about 1,000 at his read. A rookie's is a
 * projection from draft slot and college, and is worth less: on the rookies
 * of the same five seasons, with draft slot as the prior, the best fit was
 * 525 and the error was nearly flat from 400 to 750. The board's projection
 * reads more than slot, so the board uses 750. At 500 minutes a rookie's
 * season is 40% of his number, a veteran's a third.
 */
export function priorMinutesFor(playerId: string): number {
  return isRookie(playerId) ? EARLY_SEASON.rookies.priorMinutes : EARLY_SEASON.startWeights.atRead;
}

/**
 * The same, for a player whose season is `gap` BPM from his preseason read.
 *
 * One weight treats a hot start and a cold one alike, and they are not alike.
 * On the same five seasons, with the age curve on the read: a player ahead
 * of it mostly stayed ahead, so his read is worth fewer minutes (700 once he
 * is a point of BPM above it); a player behind it mostly came back, so his
 * is worth more (2,500 once he is a point below). In between the weight
 * slides, so nobody jumps on one game. Held out by season it cut the
 * rest-of-season error from 1.714 to 1.697, and beat one weight in four of
 * the five.
 *
 * At 700 minutes: a player on a hot start has this season as half his
 * number, one on a cold start as a fifth. `cold / atRead` is under e, which
 * is what keeps the blend monotone: playing worse never raises a rating
 * (earlySeason.test.ts checks it). A rookie keeps one weight; his read is a
 * projection of this season, and the fit did not cover him.
 */
export function priorMinutesAt(playerId: string, gap: number): number {
  if (isRookie(playerId)) return EARLY_SEASON.rookies.priorMinutes;
  const { atRead, hot, cold, saturatesAt } = EARLY_SEASON.startWeights;
  const t = Math.min(Math.abs(gap), saturatesAt) / saturatesAt;
  return atRead * Math.pow((gap >= 0 ? hot : cold) / atRead, t);
}

/**
 * What three past seasons miss about a player's age, in BPM.
 *
 * The preseason read is the three seasons before this one, and a player is
 * not the age he was in them. Over the rest of 2021-22 through 2025-26,
 * players of 22 and 23 beat that read by 0.7 to 0.9 BPM and players of 31 to
 * 34 fell short of it by 0.6 to 1.1. The fit is a line: 0.154 BPM a year,
 * zero at 26.7, flat below 22 and above 34, and centered so the league's
 * ratings add up to what they did. Held out by season it cut the
 * rest-of-season error from 1.773 to 1.714, in all five seasons.
 *
 * It is a gain about players. On 240 team-seasons the team projection's
 * error is 3.513 with no aging, 3.481 with ageMult alone and 3.484 with
 * both, so for teams the line is a wash on top of what ageMult already did
 * (projectionCalibration.test.ts ages players as the board does).
 */
export function ageLineBpm(age: number): number {
  const { slopePerYear, zeroAt, flatBelow, flatAbove } = EARLY_SEASON.ageCurve;
  return slopePerYear * (fitClamp(age, flatBelow, flatAbove) - zeroAt);
}

/** What ageMult takes from a player for each year past 32, in BPM: 1.7% of an
 * Apron Value near 55, at 2.34 points of value to a point of BPM. */
const AGE_MULT_AS_BPM = 0.4;

/**
 * The age line as the board applies it. Past 32 the board already ages a
 * player (ageMult), so the line gives way by what that takes and is gone by
 * 35; the two are never both charged in full. A typical player past 32 is
 * aged by about the line in all, and nobody is aged less than he was before
 * the line existed.
 */
export function ageShiftBpm(age: number): number {
  const line = ageLineBpm(age);
  return age <= 32 ? line : Math.min(0, line + AGE_MULT_AS_BPM * (age - 32));
}

/** A player's three-year weighted BPM — his recent body of work, so a single
 * down or injured season doesn't define him. Recency-weighted and shrunk for
 * low-minute seasons. */
function preseasonBpm(playerId: string): number {
  const cur = PLAYER_STATS_2026[playerId];
  const hist = PLAYER_HISTORY[playerId] ?? {};
  const seasons = [
    { bpm: cur?.bpm, mp: cur?.mp, w: 0.45 },
    { bpm: hist["2025"]?.bpm, mp: hist["2025"]?.mp, w: 0.35 },
    { bpm: hist["2024"]?.bpm, mp: hist["2024"]?.mp, w: 0.2 },
  ];
  let num = 0, den = 0, totalMp = 0;
  for (const s of seasons) {
    if (s.bpm == null || !Number.isFinite(s.bpm)) continue;
    // Confidence is STRICTLY minutes-proportional (no floor), so a garbage-time
    // handful of minutes barely counts — a +44 BPM from a 4-minute cameo used to
    // dominate here. Each season's BPM is also clipped to a sane range so a
    // freak tiny-sample number can't move a player's value.
    const conf = fitClamp((s.mp ?? 0) / 1400, 0, 1);
    const bpm = fitClamp(s.bpm, -12, 15);
    num += bpm * s.w * conf;
    den += s.w * conf;
    totalMp += s.mp ?? 0;
  }
  if (den > 0) {
    // A thin overall body of work (a few hundred career minutes) is regressed
    // toward the league mean (0), not a below-replacement prior — that de-noises
    // a small sample without biasing the league aggregate down.
    const raw = num / den;
    const shrink = totalMp / (totalMp + 350);
    // Three past seasons, moved to the age he is now. Not for a projected
    // player below: a rookie's projection is already a read on this season.
    return raw * shrink + ageShiftBpm(ageOf(playerId));
  }
  // No qualifying NBA minutes (a rookie, or a returning vet) — fall back to his
  // projected BPM (draft slot + college + consensus, or the returning-vet read)
  // so a top pick isn't valued as replacement-level and a second-rounder isn't.
  return cur?.bpm ?? PROJECTED_PLAYERS_2026[playerId]?.bpm ?? 0;
}

/**
 * How much of the accolade bonus below a rating gets.
 *
 * All of it, until Dec 30, 2026: up to 18 points, five points of BPM. Scored on
 * what followed six days between opening night and Nov 30, the 21 players with
 * the most of it were 2.35 points of BPM worse than their ratings. The teams'
 * results say the same with no box score in them: the players' ratings, weighted
 * by the minutes they went on to play, missed a team's point margin by 4.5 a
 * game with all of the bonus and by 3.7 with none. With none the award winners
 * come out a little low, so they keep a quarter. Where the share leaves them
 * even runs from 0.16 to 0.45 with the day; the teams would have it at zero
 * (rating-check.json, ratingCheck.test.ts).
 */
export const AWARD_CREDIT = 0.25;

/** Factual-accolade bonus on the Apron-Value scale. RECENT All-NBA / All-
 * Defensive (last three seasons) are weighted highest — proof a player is STILL
 * elite — with the career résumé (All-NBA, MVP/DPOY, All-Defensive, rings) added
 * as a floor so an aging great with a deep résumé isn't over-punished. Defense
 * is credited heavily (the Draymond signal a box score never sees). */
function accoladeBonus(playerId: string): number {
  const r = PLAYER_RECENT_ACCOLADES[playerId];
  const recent = (r?.nba ?? 0) * 1.5 + (r?.def ?? 0) * 1.7;
  const p = PLAYER_PEDIGREE_2026[playerId];
  const career = p
    ? Math.min(11, p.an1 * 0.9 + p.an2 * 0.55 + p.an3 * 0.35 + p.mvp * 1.4 + p.dpoy * 2.5 + p.ad * 0.9 + p.ring * 0.4 + p.as * 0.25)
    : 0;
  return Math.min(18, recent + career);
}

/** Gentle forward-aging past ~32, so a 40+ great still declines (but the
 * multi-year BPM already carries most of the age signal, so this is light). */
export function ageMult(age: number): number {
  return age <= 32 ? 1 : Math.max(0.84, 1 - (age - 32) * 0.017);
}

/** The player's ADJUSTED Apron Value (0-100) — his recent body of work
 * (multi-year BPM, which already shrinks thin seasons and carries aging)
 * with this season's play in it, lightly aged, with a little credit for factual
 * accolades. Shown everywhere and the basis for his talent weight in the rotation. */
export function adjustedAv(c: Contract): number {
  return apronValueAt(c, AWARD_CREDIT);
}
/** The same with another share of the accolade bonus, for the test that scores it. */
export function apronValueAt(c: Contract, awards: number): number {
  const base = (50 + BPM_TO_AV * multiYearBpm(c)) * ageMult(ageOf(c.playerId));
  return Math.round(fitClamp(base + awards * accoladeBonus(c.playerId), 0, 100) * 10) / 10;
}

/** Talent in impact points/100 from the adjusted value (same 50-centered scale
 * as the box metric: av 50 → 0). Drives the rotation weighting. */
function adjustedPts(c: Contract): number {
  return (adjustedAv(c) - 50) * 0.268;
}

/** The player's headline impact number (0-100). */
export function impactScoreOf(c: Contract): number {
  return Math.round(adjustedAv(c));
}
/** Talent above replacement, in impact points/100 (0-centered) — the unit the
 * fairness meter and trade finder sum. A below-replacement throw-in is ~0. */
export function impactMeterOf(c: Contract): number {
  return Math.max(0, adjustedPts(c));
}

/** Primary position (PG/SG/SF/PF/C), or undefined if we have no sample. */
export function positionOf(playerId: string): string | undefined {
  return POSITIONS_2026[playerId];
}

/**
 * TRADE VALUE (5–99): what a player is worth as an asset — his production
 * (wins from VORP/BPM, dollar-valued) against what his contract pays, with
 * market floors for currently-elite players, a prime-max floor, youth premium,
 * aging discount, and contract-term effects. Calibrated so the ladder matches
 * consensus: young stars on value deals at the top, fair-market stars in the
 * 60s–90s, and the contracts teams attach picks to at the bottom.
 */
export function assetScoreOf(c: Contract): number | undefined {
  const salary = salaryForYear(c, YEAR);
  if (salary <= 0) return undefined;
  const r = RATINGS[c.playerId];
  const yos = EXPERIENCE[c.playerId] ?? 8;
  const yrsRemaining = c.years.filter((y) => y.leagueYear >= YEAR && y.salary > 0).length;

  if (!r) {
    // No NBA sample (rookies): asset value tracks draft slot via scale salary.
    return Math.round(Math.min(92, 32 + (salary / 16_000_000) * 58));
  }

  const WIN$ = 3_300_000;
  // Injury-adjust: a low-minutes season projects from the per-minute rate.
  let vorp = r.vorp;
  if (r.mp < 1600 && r.mp >= 400) {
    vorp = Math.max(vorp, 0.6 * (r.bpm + 2) * 0.514);
  }
  // Star scarcity: wins above ~2.5 VORP don't come apart — they're worth extra.
  let prod = (vorp + Math.max(0, vorp - 2.5) * 0.6) * 2.7 * WIN$;
  // Market floors by current production rate — the trade market never treats a
  // currently-elite player as a strongly negative asset, whatever his salary.
  if (r.bpm >= 7) prod = Math.max(prod, salary * 1.35);
  else if (r.bpm >= 4) prod = Math.max(prod, salary * 1.1);
  else if (r.bpm >= 2) prod = Math.max(prod, salary * 0.85);
  // A prime-age near-max player is worth ≥ ~125% of a binding max.
  if (yos <= 10 && salary >= 0.18 * C.salaryCap) prod = Math.max(prod, salary * 1.4);
  if (yos >= 12) prod *= Math.max(0.78, 1 - 0.03 * (yos - 11));
  if (yos <= 5) prod *= 1 + 0.06 * (6 - yos);

  let surplus = prod - salary;
  // Salary-credibility damper: surplus earned on tiny contracts is partly
  // opportunity, not proven asset value — stars on real money keep 100%.
  if (surplus > 0) surplus *= Math.min(1, 0.55 + salary / 40_000_000);
  const yrs = Math.min(yrsRemaining, 4);
  if (surplus > 0) surplus *= Math.min(1.2, 1 + 0.07 * (yrs - 1));
  // A bad contract's drag caps near half its salary (the picks-to-dump price).
  else surplus = Math.max(surplus * (0.6 + 0.2 * yrs), -0.55 * salary);

  const score =
    surplus >= 0
      ? 40 + 29 * Math.asinh(surplus / 15_000_000)
      : 40 - 20 * Math.asinh(-surplus / 22_000_000);
  return Math.round(Math.max(5, Math.min(99, score)));
}

/** Talent units for the fairness meter and trade finder — impact points above
 * replacement, so a net-negative player or throw-in contributes ~nothing. */
export function assetMeterValue(c: Contract): number {
  return impactMeterOf(c);
}

/** @deprecated superseded by assetScoreOf/assetMeterValue (kept for compat). */
export function tradeValue(rating: number | undefined): number {
  if (rating == null) return 0;
  return Math.round(Math.pow(Math.max(0, rating - 58), 1.7) / 2.8);
}

/** Where the ORIGIN team's pick is expected to land: rank all 30 rosters by
 * VORP (1 = weakest → best pick), lottery-flattened at the top. */
let strengthRank: Map<string, number> | null = null;
function pickRankOf(team: string): number {
  if (!strengthRank) {
    const vorp = new Map<string, number>();
    for (const c of BASE_CONTRACTS) {
      if (currentSalary(c) <= 0) continue;
      const r = RATINGS[c.playerId];
      if (r) vorp.set(c.teamId, (vorp.get(c.teamId) ?? 0) + Math.max(0, r.vorp));
    }
    const order = [...TEAM_IDS].sort((a, b) => (vorp.get(a) ?? 0) - (vorp.get(b) ?? 0));
    strengthRank = new Map(order.map((t, i) => [t, i + 1]));
  }
  return strengthRank.get(team) ?? 15.5;
}

/** Trade value of a future draft pick, in the same meter units as
 * assetMeterValue. Expected slot comes from the origin team's current roster
 * strength, mean-reverting toward mid-round the further out the draft year
 * (a 2031 pick from anyone is close to a coin flip); slot maps to value on a
 * rookie-contract surplus curve. Unknown origin → league-average slot. */
export function pickValue(year: number, round: 1 | 2, origin?: string): number {
  const dist = Math.max(0, year - (Number(YEAR.slice(0, 4)) + 1));
  const revert = Math.pow(0.72, dist);
  const rank = origin ? pickRankOf(origin) : 15.5;
  // Lottery flattening: the worst team's EXPECTED slot is ~2.5, not 1.
  const now = 2.5 + (rank - 1) * (27.5 / 29);
  const slot = now * revert + 15.5 * (1 - revert);
  // Impact-points units (pts/100 above replacement) on the SAME scale as a
  // player's assetMeterValue, so picks and players trade like-for-like: a top
  // first ≈ a low starter (~2.7), a mid first ≈ a rotation piece (~1.4), a late
  // first ≈ a fringe rotation player (~0.8), seconds a fraction of that. Kept to
  // 0.1 precision — NOT rounded to a whole number, which used to collapse a
  // contender's first and every second to 0.
  const meter =
    round === 1
      ? 2.9 * Math.exp(-0.05 * (slot - 1))
      : 0.5 * Math.exp(-0.05 * (slot - 1));
  return Math.round(meter * Math.pow(0.97, dist) * 10) / 10;
}

/** Value of a pick-SWAP right, on the SAME meter units as pickValue. A swap
 * lets the holder take the more favorable of two same-year/round firsts and
 * leaves the counterparty the less favorable — a modest option worth a fraction
 * of an average pick between the two teams. We deliberately do NOT project which
 * team finishes better (records that far out are unknowable, per the sim's
 * design), so the value is symmetric: the holder gains it, the grantor loses it.
 * The share is small because both sides already own a pick that year — a swap
 * only trades the marginal upside, not the pick itself. */
export function pickSwapValue(
  year: number,
  round: 1 | 2,
  teamA?: string,
  teamB?: string,
): number {
  const base = (pickValue(year, round, teamA) + pickValue(year, round, teamB)) / 2;
  return Math.round(base * 0.35 * 10) / 10;
}
export function rosterOf(contracts: Contract[], teamId: string): Contract[] {
  return contracts
    .filter((c) => c.teamId === teamId && currentSalary(c) > 0 && !c.deadMoney)
    .sort((a, b) => currentSalary(b) - currentSalary(a));
}

/** Waived/stretched charges on this team's books — on the sheet, off the roster. */
export function deadMoneyOf(contracts: Contract[], teamId: string): Contract[] {
  return contracts
    .filter((c) => c.teamId === teamId && c.deadMoney && currentSalary(c) > 0)
    .sort((a, b) => currentSalary(b) - currentSalary(a));
}

/** What waiving a player does to the cap. Only GUARANTEED money becomes dead
 * money — non-guaranteed years and unexercised team options wash out, and a
 * player option is owed (`securedSalary`). `straightYears` is the dead-money
 * schedule if you DON'T stretch (the guaranteed years, charged as they were
 * scheduled); `stretch` is the Art. VII §7(d)(6) spread, which from Sept. 1
 * takes in only the seasons after this one, and is null when there are none;
 * `stretchedYears` is the whole schedule with it. Pass the sheet he is waived
 * from: the 15% limit counts the team's other waived players too. This is the
 * single source of truth for both the Waive drawer preview and applyMove, so
 * the number you see is exactly the number that books. */
export interface WaiveComputation {
  guaranteedTotal: number;
  remainingSeasons: number;
  straightYears: ContractYear[];
  stretch: Stretch | null;
  stretchedYears: ContractYear[];
  /** Set while this season isn't fully guaranteed. `days` is what he will have
   * been paid for, the two on waivers included; `earned` says that is what he
   * is owed, rather than the part that was guaranteed. `lastDay` is the last
   * day he can be waived for less than the whole season. */
  open?: { guaranteed: number; days: number; earned: boolean; lastDay: string };
  /** The most he could give back in a buyout: what he is owed and hasn't
   * earned yet. */
  unearned: number;
  /** What players usually give back: what a minimum contract with the next
   * team would pay him from the day he clears waivers, so he comes out even.
   * "Many players who are bought out give up roughly the amount of money
   * they'll make on new prorated minimum-salary contracts" (Hoops Rumors,
   * Feb 17, 2024), and the reported figures are that to the dollar: Kyle
   * Lowry's $1,138,964 in Feb 2024 is 62/174 of the ten-year minimum, and
   * Caldwell-Pope's $3,876,529 in Jul 2026 is all of it. */
  usualGiveBack: number;
}
/** The last day this season can be ended for less than all of it. */
const lastOpenDay = (y: ContractYear) => dayBefore(fullyGuaranteedFrom(y, CALENDAR));
/** Whether some of a season could still be lost if his contract ended on `day`. */
export const isOpenOn = (c: Contract, y: ContractYear, day: string = SIM_DATE): boolean =>
  !c.deadMoney && !isOption(y) && y.salary > 0 && y.guarantee !== "full" && securedSalary(c, y, day, CALENDAR) < y.salary;

/**
 * What a waive leaves on the team's books. With `giveBack` it is a buyout: he
 * and the team amend the contract to cut what he is owed once he clears
 * waivers (Art. II §3(p)), and the cut is "allocated pro rata over the
 * then-current and each remaining Salary Cap Year on the basis of the
 * remaining unearned protected Base Compensation" (Art. VII §7(d)(5)(i)). He
 * keeps what he has earned.
 */
export function computeWaive(c: Contract, sheet: Contract[] = [], giveBack = 0): WaiveComputation {
  const fwd = c.years.filter((y) => y.leagueYear >= YEAR && y.guarantee !== "team_option");
  // Each season for what it owes him: see `securedSalary`. He is paid for the
  // two days he spends on waivers.
  const owedYears: ContractYear[] = fwd.flatMap((y) => {
    const owed = y.salary > 0 ? securedSalary(c, y, SIM_DATE, CALENDAR, WAIVER_DAYS) : 0;
    return owed > 0 ? [{ leagueYear: y.leagueYear, salary: owed, guarantee: "full" as const }] : [];
  });
  const now = fwd.find((y) => y.leagueYear === YEAR);
  const guaranteed = now?.guaranteed ?? 0;
  const { days } = daysEarned(c, SIM_DATE, CALENDAR, WAIVER_DAYS);
  const owedNow = owedYears.find((y) => y.leagueYear === YEAR)?.salary ?? 0;
  const { of } = daysEarned(c, SIM_DATE, CALENDAR, WAIVER_DAYS);
  // Base Compensation only: a trade bonus has been paid.
  const bonusIn = (year: string) => c.bonusInSalary?.[year] ?? 0;
  const unearnedOf = (y: ContractYear) =>
    Math.max(0, y.salary - bonusIn(y.leagueYear) - (y.leagueYear === YEAR ? Math.round((((now?.salary ?? 0) - bonusIn(YEAR)) / of) * days) : 0));
  const unearned = owedYears.reduce((s, y) => s + unearnedOf(y), 0);
  const minimum = C.minimumSalaries[Math.min(10, Math.max(0, Math.floor(experienceOf(c.playerId))))]!;
  const usualGiveBack = Math.min(unearned, Math.round((minimum * seasonDaysLeft(isoPlusDays(SIM_DATE, WAIVER_DAYS), CALENDAR)) / regularSeasonDays(CALENDAR)));
  const cut = Math.max(0, Math.min(giveBack, unearned));
  const straightYears = cut > 0 ? owedYears.map((y) => ({ ...y, salary: y.salary - Math.round((cut * unearnedOf(y)) / unearned) })) : owedYears;
  const open = now && isOpenOn(c, now) ? { guaranteed, days, earned: owedNow > guaranteed, lastDay: lastOpenDay(now) } : undefined;
  const guaranteedTotal = straightYears.reduce((s, y) => s + y.salary, 0);
  const remainingSeasons = fwd.length || 1;
  const otherWaived: Record<string, number> = {};
  for (const d of sheet)
    if (d.deadMoney && d.teamId === c.teamId && d.playerId !== c.playerId)
      for (const y of d.years) otherWaived[y.leagueYear] = (otherWaived[y.leagueYear] ?? 0) + y.salary;
  const stretch = stretchOn(SIM_DATE, straightYears, remainingSeasons, CALENDAR, C, otherWaived);
  const stretchedYears = stretch ? [...straightYears.filter((y) => y.leagueYear < stretch.from), ...spreadYears(stretch)] : straightYears;
  return { guaranteedTotal, remainingSeasons, straightYears, stretch, stretchedYears, unearned, usualGiveBack, ...(open ? { open } : {}) };
}

export interface FreeAgent {
  playerId: string;
  playerName: string;
  priorTeam: string;
  lastSalary: number;
  hold: number;
  yearsOfService: number;
  /** Bird sub-type (Spotrac); defaults to full Bird when unknown. */
  birdStatus: BirdStatus;
  /** UFA / RFA / Two-Way (Spotrac). */
  faType?: string;
  /** True if the team has renounced this FA's cap hold (and Bird rights). */
  renounced?: boolean;
  /** Renounced by the REAL July (feed-derived room spending) — permanent;
   * the sim can't restore a hold the team already spent. */
  renouncedInWorld?: boolean;
  /** Released during this Regular Season: the day, and the salary his
   * contract paid for the season before it was terminated. */
  terminated?: { on: string; salary: number };
}

/**
 * Art. VII §2(e)(4), row D. Signing, during the Regular Season, a player
 * whose contract was terminated that season and paid more than the
 * non-taxpayer mid-level is a first-apron transaction: the team can't finish
 * over the first apron, and is capped there for the rest of the season.
 */
export function isRowDSigning(fa: Pick<FreeAgent, "terminated">, today: string = SIM_DATE): boolean {
  return (
    !!fa.terminated &&
    isRegularSeason(today, CALENDAR) &&
    isRegularSeason(fa.terminated.on, CALENDAR) &&
    fa.terminated.salary > C.nonTaxpayerMLE + 1
  );
}

/** The first day he can sign: today, or once two days on waivers are up. */
export function signableFrom(fa: Pick<FreeAgent, "terminated">): string {
  const clears = fa.terminated ? isoPlusDays(fa.terminated.on, WAIVER_DAYS) : SIM_DATE;
  return clears > SIM_DATE ? clears : SIM_DATE;
}

/**
 * Players the feed shows released during this Regular Season who have cleared
 * waivers and signed nowhere since. They are free agents with no team's
 * rights attached. A player released today or yesterday is still on waivers
 * and is not here yet.
 */
function releasedThisSeason(contracts: Contract[], today: string): FreeAgent[] {
  if (!isRegularSeason(today, CALENDAR)) return [];
  const signed = new Set(contracts.filter((c) => !c.deadMoney && salaryForYear(c, YEAR) > 0).map((c) => c.playerId));
  const out: FreeAgent[] = [];
  for (const [k, t] of TERMINATED) {
    const on = LAST_RELEASE.get(k);
    if (!on || !RELEASED.has(k) || !isRegularSeason(on, CALENDAR)) continue;
    if (isoPlusDays(on, WAIVER_DAYS) > today || signed.has(t.playerId)) continue;
    out.push({
      playerId: t.playerId,
      playerName: t.playerName,
      priorTeam: t.team,
      lastSalary: t.salary,
      hold: 0,
      yearsOfService: EXPERIENCE[t.playerId] ?? 8,
      birdStatus: "non_bird",
      faType: "UFA",
      renounced: true,
      terminated: { on, salary: t.salary },
    });
  }
  return out;
}
export function freeAgentsOf(contracts: Contract[], today: string = SIM_DATE): FreeAgent[] {
  const derived = contracts
    .filter(
      (c) =>
        salaryForYear(c, "2025-26") > 0 &&
        salaryForYear(c, "2026-27") === 0 &&
        c.signedUsing !== "Two-Way" &&
        !c.deadMoney,
    )
    // Waived DURING 2025-26 (before the transactions window opens Jun 8):
    // their expiring rows would otherwise synthesize phantom holds — the
    // Saric class, reported by @Ianberlin23.
    .filter((c) => !MIDSEASON_WAIVED.has(normName(c.playerName)))
    .map((c) => {
      const lastSalary = salaryForYear(c, "2025-26");
      const info = FREE_AGENT_INFO[normName(c.playerName)];
      const override = FA_OVERRIDES[normName(c.playerName)];
      const birdStatus: BirdStatus = (override?.birdStatus as BirdStatus) ?? info?.birdStatus ?? "bird";
      const yos = EXPERIENCE[c.playerId] ?? 8;
      // Approximation (documented on /accuracy): an RFA with ≤4 YOS is coming
      // off a rookie-scale deal — Art. VII §4(d)(1)(ii) 250%/300% holds.
      const offRookieScale = faTypeOf(c.playerName) === "RFA" && yos <= 4;
      return {
        playerId: c.playerId,
        playerName: c.playerName,
        priorTeam: c.teamId,
        lastSalary,
        hold: capHold(lastSalary, C, birdStatus, offRookieScale),
        yearsOfService: yos,
        birdStatus,
        faType: faTypeOf(c.playerName),
      };
    });
  // Waived veterans who are unsigned UFAs (DeRozan, Cole Anthony…). A waiver
  // extinguishes Bird rights and leaves no team hold, so they carry hold 0 and
  // renounced=true — signable by anyone via room, an exception, or a minimum.
  const have = new Set(derived.map((f) => f.playerId));
  const waived: FreeAgent[] = WAIVED_FREE_AGENTS.filter((w) => !have.has(w.playerId)).map((w) => ({
    playerId: w.playerId,
    playerName: w.name,
    priorTeam: w.priorTeam,
    lastSalary: w.lastSalary,
    hold: 0,
    yearsOfService: EXPERIENCE[w.playerId] ?? 8,
    birdStatus: "non_bird" as BirdStatus,
    faType: "UFA",
    renounced: true,
  }));
  const listed = new Set([...have, ...waived.map((f) => f.playerId)]);
  const released = releasedThisSeason(contracts, today).filter((f) => !listed.has(f.playerId));
  return [...derived, ...waived, ...released].sort((a, b) => b.lastSalary - a.lastSalary);
}
export function holdsByTeam(fas: FreeAgent[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const fa of fas) out[fa.priorTeam] = (out[fa.priorTeam] ?? 0) + fa.hold;
  return out;
}

/* ----------------------------- GM moves ----------------------------- */

/** Pick ids are `TEAM|YEAR|ROUND` (e.g. "BOS|2028|1") — TEAM is the ORIGINAL
 * owner; current ownership is derived from the move ledger. */
export type Move =
  | {
      kind: "trade";
      label: string;
      players: { playerId: string; to: string }[];
      /** Draft picks changing hands outright (by original-owner pick id). */
      picks?: { id: string; from?: string; to: string }[];
      /** Pick-swap RIGHTS created in this trade: `favoredTo` gets the more
       *  favorable of the two teams' same-year/round firsts, `otherTeam` the
       *  less favorable. A right, not a concrete transfer — pick ownership (and
       *  therefore Stepien coverage) is unchanged, so applyMove ignores these. */
      pickSwaps?: { year: number; round: 1 | 2; favoredTo: string; otherTeam: string }[];
      /** TPE absorption chosen when the trade was staged (per team). */
      tpeUse?: Record<string, TpeUse>;
      /** A signing exception that took incoming players by assignment (per
       * team), chosen when the trade was staged. `charged` is what it cost
       * the exception; a later signing sees that much less of it. */
      exceptionUse?: Record<string, ExceptionPlan>;
      /** Optional cash sent in the trade; row I creates a second-apron hard cap. */
      cash?: { from: string; to: string; amount: number }[];
      /** Set when the trade was made with the board on deadline day: it was
       * judged on Feb. 11, with the freezes that lift by then lifted. Absent =
       * made today (or saved before trades recorded their day). */
      day?: "deadline";
    }
  | {
      kind: "sign";
      label: string;
      playerId: string;
      playerName: string;
      teamId: string;
      salary: number;
      /** Contract length in seasons (defaults to 1). Later years get raises. */
      years?: number;
      /** The exception used (for MLE/BAE consumption tracking). */
      mechanism?: MechanismId;
      /** A new FA signing is trade-restricted; an extension (false) stays eligible. */
      restricted?: boolean;
      /** Override the default free-agent freeze text. Old saves carry a
       * matched offer sheet here; new ones use `matchedSheetFrom`. */
      restrictionText?: string;
      /** The prior team matched this team's offer sheet (Art. XI §5). The deal
       * keeps the sheet's 5% raises, and for a year the player must consent to
       * a trade and can't be sent to this team. */
      matchedSheetFrom?: string;
      /** He was released this season from a contract paying more than the
       * mid-level, so signing him caps the team at the first apron for the
       * season (Art. VII §2(e)(4), row D). */
      rowD?: boolean;
      /** The day he signs, when it isn't the day of the move: he was let go
       * and has two days on waivers first. A minimum is priced from it. */
      on?: string;
    }
  | {
      kind: "sign_trade";
      label: string;
      playerId: string;
      playerName: string;
      toTeam: string;
      salary: number;
      /** Contract length — a sign-and-trade contract must run 3+ seasons. */
      years?: number;
      /** The free agent's old team (receives the return package). */
      fromTeam?: string;
      /** Players the acquirer sends back to fromTeam to match. */
      returnPlayers?: string[];
      /** Every OTHER player moving in the same deal (board-built S&Ts can be
       * full multi-team trades — these legs move exactly like a trade's). */
      players?: { playerId: string; to: string }[];
      /** Draft picks the acquirer sends back with the return package. */
      picks?: { id: string; from?: string; to: string }[];
      /** The sender's rights used for the re-sign leg — drives raises (8%
       * Bird/Early-Bird, 5% Non-Bird) and the engine's structure checks. */
      birdStatus?: "bird" | "early_bird" | "non_bird";
      /** Prior salary — recorded so base-year compensation can attach. */
      priorSalary?: number;
      /** Base-year comp applies (over-cap re-sign at a >20% raise). */
      byc?: boolean;
      /** The sender took back more than its (BYC-reduced) outgoing under
       * expanded matching — first-apron hard cap on the sender (row E). */
      senderHardCapped?: boolean;
    }
  | {
      // Give up a free agent's cap hold (and Bird rights) to free up room.
      kind: "renounce";
      label: string;
      playerId: string;
      playerName: string;
      team: string;
    }
  | {
      // Add extension years to a rostered player's contract. The extended
      // player is trade-frozen for 6 months (2023 CBA).
      kind: "extend";
      label: string;
      playerId: string;
      playerName: string;
      salary: number;
      years: number;
      /** The option at the end of his contract is turned down as part of the
       * extension, which then starts in that season (Art. VII §7(a)(2)(iii)). */
      overOption?: boolean;
    }
  | {
      kind: "waive";
      label: string;
      playerId: string;
      stretch?: boolean;
      /** A buyout: the dollars he gives back to be let go. */
      buyout?: number;
    };


/** Build the season rows for a new deal: first-year `salary` plus standard
 * raises (8% for Bird re-signings, 5% otherwise) for `years` seasons. A
 * minimum contract has the minimum scale's seasons and not 5% raises, and the
 * scale stops at four. */
function signingYears(
  salary: number,
  years: number,
  mechanism?: MechanismId,
  yos?: number,
): ContractYear[] {
  const n = Math.max(1, Math.min(years, 5));
  const raise = mechanism === "bird" ? 0.08 : 0.05;
  const startYear = Number(YEAR.slice(0, 4)); // 2026
  return Array.from({ length: n }, (_, k) => ({
    leagueYear: `${startYear + k}-${String((startYear + 1 + k) % 100).padStart(2, "0")}`,
    salary: Math.max(Math.round(salary * (1 + raise * k)), mechanism === "minimum" && yos != null && k > 0 && k < 4 ? scaleMinimum(yos, k) : 0),
    guarantee: "full" as const,
  }));
}

/* A freeze a session move puts on a contract, dated from the sim's day exactly
 * as stampTradeEligibility dates the feed's. These used to be bare text with no
 * date, and `tradeableOn` reads an undated restriction as permanent: a player
 * signed on the board in November stayed frozen in deadline mode, three days
 * after the CBA frees him, and a traded player could never be aggregated. */
type SessionFreeze = Pick<Contract, "restriction" | "tradeableFrom" | "restrictionCite">;
const NO_FREEZE: SessionFreeze = { restriction: undefined, tradeableFrom: undefined, restrictionCite: undefined };
/** The text the sign drawer wrote for a matched offer sheet before the move
 * carried `matchedSheetFrom`. Saved sessions and shared links still hold it. */
const LEGACY_MATCHED_SHEET = /^matched offer sheet/i;

/** Art. VII §8(d)(ii): a free-agent signing waits for the later of Dec. 15 and three months. */
function freeAgentFreeze(): SessionFreeze {
  const from = later(CALENDAR.dec15, isoPlusMonths(SIM_DATE, 3));
  return {
    restriction: `signed as a free agent ${md(SIM_DATE)}, so he waits for the later of Dec. 15 and three months: tradeable ${shortDate(from)}`,
    tradeableFrom: from,
    restrictionCite: "2023 CBA Art. VII §8(d)(ii)",
  };
}
/** §8(d)(iii): an over-the-cap re-sign above 120% waits for the later of Jan. 15 and three months. */
function birdRaiseFreeze(): SessionFreeze {
  const from = later(CALENDAR.jan15, isoPlusMonths(SIM_DATE, 3));
  return {
    restriction: `re-signed ${md(SIM_DATE)} for more than 120% of his old salary while over the cap, so he waits for the later of Jan. 15 and three months: tradeable ${shortDate(from)}`,
    tradeableFrom: from,
    restrictionCite: "2023 CBA Art. VII §8(d)(iii)",
  };
}
/** §8(f)(i): an extension past extend-and-trade limits freezes him for six months. */
function extensionFreeze(): SessionFreeze {
  const from = isoPlusMonths(SIM_DATE, 6);
  return {
    restriction: `extended ${md(SIM_DATE)} past what an extend-and-trade allows, which freezes him for six months: tradeable ${shortDate(from)}`,
    tradeableFrom: from,
    restrictionCite: "2023 CBA Art. VII §8(f)(i)",
  };
}
/** A sign move's freeze. Custom text (an old save) keeps its words; the legacy
 * matched-sheet text is the one-year no-trade it always described, now dated. */
function signFreeze(m: Extract<Move, { kind: "sign" }>): SessionFreeze {
  if (m.restricted === false) return NO_FREEZE;
  if (m.restrictionText == null) return freeAgentFreeze();
  if (LEGACY_MATCHED_SHEET.test(m.restrictionText))
    return { restriction: m.restrictionText, tradeableFrom: isoPlusMonths(SIM_DATE, 12), restrictionCite: "2023 CBA Art. XI §5(j)" };
  return { restriction: m.restrictionText, tradeableFrom: undefined, restrictionCite: undefined };
}
/** Art. VII §6(j)(4)(i): a player acquired by trade can't be combined with
 * other salaries for two months. */
const acquiredByTrade = () => ({ noAggregate: true as const, aggregateFrom: aggregateFromFor(SIM_DATE) });

/**
 * What a signing made on the board costs this season, after the two
 * adjustments that make the charge differ from the salary on the offer. A
 * one-year minimum for a veteran counts at the two-year figure (Art. VII
 * §3(f)). And a minimum contract signed after opening night pays, and counts,
 * the minimum times the days left in the season over the days in it (Art. I
 * §1(kk)(ii)): signed with 154 of 174 left, 154/174ths. The signing sheet and
 * the move reducer both read this, so the preview is the number that books.
 */
export function boardFirstYear(
  playerId: string,
  salary: number,
  years: number,
  mechanism?: MechanismId,
  on: string = SIM_DATE,
): { booked: number; paid: number; days: number | null } {
  const deemed = years === 1 ? deemedMinSalary(playerId, salary, 1, mechanism ?? "unspecified") : salary;
  if (!IN_SEASON || mechanism !== "minimum") return { booked: deemed, paid: salary, days: null };
  const days = seasonDaysLeft(on, CALENDAR);
  const share = days / regularSeasonDays(CALENDAR);
  return { booked: Math.round(deemed * share), paid: Math.round(salary * share), days };
}

/** His contract once a trade has paid its bonus: on the salary of each season
 * it is spread over, and gone, since it is paid once. */
function withBonusPaid(c: Contract, date: string): Contract {
  const b = c.deadMoney ? null : tradeBonusOn(c, C, date);
  if (!b) return c;
  return {
    ...c,
    tradeKickerPct: undefined,
    tradeKickerMax: undefined,
    bonusInSalary: b.seasons,
    years: c.years.map((y) => {
      const add = b.seasons[y.leagueYear] ?? 0;
      return add ? { ...y, salary: y.salary + add, ...(y.guaranteed != null ? { guaranteed: y.guaranteed + add } : {}) } : y;
    }),
  };
}

/** Apply one GM move to a contracts list, returning a new list (immutable). */
export function applyMove(contracts: Contract[], m: Move): Contract[] {
  if (m.kind === "trade") {
    const dest = new Map(m.players.map((p) => [p.playerId, p.to]));
    const date = m.day === "deadline" ? CALENDAR.tradeDeadline : SIM_DATE;
    // Acquired players can't be aggregated for two months. Base-year comp does
    // NOT follow a player to a team that didn't re-sign him, so clear it.
    return contracts.map((c) =>
      dest.has(c.playerId)
        ? {
            ...withBonusPaid(c, date),
            teamId: dest.get(c.playerId)!,
            ...acquiredByTrade(),
            bycPriorSalary: undefined,
          }
        : c,
    );
  }
  if (m.kind === "sign") {
    // A matched offer sheet copies the other team's terms, and a sheet's
    // raises are capped at 5% however it is matched (raiseFor says the same
    // of the feed's). The drawer books the match as a Bird signing so no
    // exception is charged, which used to hand it Bird's 8% as well.
    const matched = m.matchedSheetFrom != null || LEGACY_MATCHED_SHEET.test(m.restrictionText ?? "");
    let yrs = signingYears(m.salary, m.years ?? 1, matched ? undefined : m.mechanism, experienceOf(m.playerId));
    const first = boardFirstYear(m.playerId, m.salary, yrs.length, m.mechanism, m.on);
    yrs = [{ ...yrs[0]!, salary: first.booked }, ...yrs.slice(1)];
    const paidDays = first.days ?? undefined;
    const freeze = signFreeze(m);
    // Art. XI §5(j), as the feed encodes it: for a year he must consent to any
    // trade and can't be sent to the team whose sheet was matched. Neither is
    // a freeze; he is tradeable, with consent, on his free-agent date.
    const sheet: Partial<Contract> = m.matchedSheetFrom
      ? {
          notTradeableTo: m.matchedSheetFrom,
          notTradeableToUntil: isoPlusMonths(SIM_DATE, 12),
          vetoReason: `had his offer sheet matched ${md(SIM_DATE)}, so for a year he must consent to any trade, and can't be sent to ${m.matchedSheetFrom} until ${shortDate(isoPlusMonths(SIM_DATE, 12))} (Art. XI §5(j))`,
        }
      : {};
    // Skip DEAD-MONEY rows. A waived free agent (DeRozan, Cole Anthony, the
    // whole roster-corrections `waivedFreeAgents` class) exists on the sheet
    // ONLY as his old team's dead-money charge — he has no live contract row.
    // Matching that row and rewriting it in place did two wrong things at once:
    // the old team's dead money vanished, and the signing team got a dead-money
    // charge instead of a player, because `deadMoney: true` rode along in the
    // spread. Signing him has to MINT a new row (the fall-through below) and
    // leave the charge where it belongs.
    const idx = contracts.findIndex((c) => c.playerId === m.playerId && !c.deadMoney);
    if (idx >= 0) {
      const c = contracts[idx]!;
      const prior = c.years.find((y) => y.leagueYear === "2025-26")?.salary ?? 0;
      const copy = [...contracts];
      copy[idx] = {
        ...c,
        teamId: m.teamId,
        // Keep only past seasons; the new deal replaces this year forward.
        years: [...c.years.filter((y) => y.leagueYear < YEAR), ...yrs],
        paidDays,
        ...freeze,
        ...sheet,
        // A re-signed free agent is a brand-new contract — not "recently
        // acquired via trade" and not (yet) a base-year player.
        noAggregate: undefined,
        aggregateFrom: undefined,
        bycPriorSalary: undefined,
      };
      // Base-year comp arises only when re-signing your OWN free agent to a
      // >20% raise AND the re-signing keeps the team over the salary cap.
      if (c.teamId === m.teamId && prior > 0 && m.salary > prior * 1.2) {
        const teamAfter = copy
          .filter((x) => x.teamId === m.teamId)
          .reduce(
            (s, x) => s + (x.years.find((y) => y.leagueYear === YEAR)?.salary ?? 0),
            0,
          );
        if (teamAfter > C.salaryCap) {
          copy[idx] = {
            ...copy[idx]!,
            bycPriorSalary: prior,
            // CBA Art. VII §8(d)(iii): this exact re-signing (over-cap Bird at
            // >120%) is frozen until Jan. 15, not Dec. 15.
            ...(m.restricted === false ? NO_FREEZE : birdRaiseFreeze()),
          };
        }
      }
      return copy;
    }
    return [
      ...contracts,
      {
        playerId: m.playerId,
        playerName: m.playerName,
        teamId: m.teamId,
        years: yrs,
        paidDays,
        signedUsing: "GM sign",
        ...freeze,
        ...sheet,
      },
    ];
  }
  if (m.kind === "sign_trade") {
    // A sign-and-trade contract must run at least 3 seasons (year 1 guaranteed).
    // Raises follow the rights used on the re-sign leg: 8% Bird/Early-Bird,
    // 5% Non-Bird.
    const n = Math.max(3, Math.min(m.years ?? 3, 4));
    const start = Number(YEAR.slice(0, 4));
    const stRaise = m.birdStatus === "non_bird" ? 0.05 : 0.08;
    const yrs: ContractYear[] = Array.from({ length: n }, (_, k) => ({
      leagueYear: `${start + k}-${String((start + 1 + k) % 100).padStart(2, "0")}`,
      salary: Math.round(m.salary * (1 + stRaise * k)),
      guarantee: "full",
    }));
    const base = {
      teamId: m.toTeam,
      ...acquiredByTrade(),
      // A sign-and-trade acquisition is a newly-signed free agent — trade-
      // restricted (the later of Dec. 15 and three months), same as a plain signing.
      ...freeAgentFreeze(),
      signedUsing: "Sign-and-trade",
      // An over-cap re-sign at a >20% raise makes him a base-year player: his
      // outgoing value in any further trade is max(50% of new salary, prior).
      bycPriorSalary: m.byc && m.priorSalary ? m.priorSalary : undefined,
    };
    // Return package + any other legs of the deal: everyone else moves the
    // way a trade moves them (2-month aggregation freeze, BYC cleared).
    const ret = new Set(m.returnPlayers ?? []);
    const legs = new Map((m.players ?? []).map((p) => [p.playerId, p.to]));
    let out = contracts.map((c) => {
      if (ret.has(c.playerId) && m.fromTeam)
        return { ...c, teamId: m.fromTeam, ...acquiredByTrade(), bycPriorSalary: undefined };
      if (legs.has(c.playerId) && c.playerId !== m.playerId)
        return { ...c, teamId: legs.get(c.playerId)!, ...acquiredByTrade(), bycPriorSalary: undefined };
      return c;
    });
    const i = out.findIndex((c) => c.playerId === m.playerId);
    if (i >= 0) {
      const c = out[i]!;
      out = [...out];
      out[i] = { ...c, ...base, years: [...c.years.filter((y) => y.leagueYear < YEAR), ...yrs] };
      return out;
    }
    return [
      ...out,
      { playerId: m.playerId, playerName: m.playerName, ...base, years: yrs },
    ];
  }
  // Renouncing changes no contract — its effect (dropping the free agent's cap
  // hold) is derived from the move list in the store.
  if (m.kind === "renounce") return contracts;
  if (m.kind === "extend") {
    const i = contracts.findIndex((c) => c.playerId === m.playerId);
    if (i < 0) return contracts;
    const c = contracts[i]!;
    // Extension years start the season after the current contract's last year,
    // or in its option season when the option is turned down as part of it.
    const routes = extensionRoutes(c, SIM_DATE, CALENDAR);
    const route = (m.overOption && routes.find((r) => r.overOption)) || routes[0]!;
    // One that keeps an option at the end of the contract picks it up.
    const kept = c.years
      .filter((y) => y.leagueYear < route.start)
      .map((y) => (y.leagueYear > YEAR && isOption(y) ? { ...y, guarantee: "full" as const, guaranteed: undefined } : y));
    const newYears: ContractYear[] = Array.from({ length: m.years }, (_, k) => ({
      leagueYear: seasonFrom(Number(route.start.slice(0, 4)) + k),
      salary: Math.round(m.salary * (1 + 0.08 * k)), // 8% extension raises
      guarantee: "full",
    }));
    // CBA Art. VII §8(f)(i): the 6-month trade freeze applies only when the
    // extension EXCEEDS extend-and-trade limits — covers 5+ seasons, or a
    // first-year salary beyond 120% of the final existing year (or 120% of the
    // estimated average salary). A modest extension stays trade-eligible.
    const coveredSeasons = route.seasonsLeft + m.years;
    const etLimit = Math.max(route.finalSalary * 1.2, C.estimatedAverageSalary * 1.2);
    const freezes = coveredSeasons >= 5 || m.salary > etLimit + 1;
    const copy = [...contracts];
    copy[i] = {
      ...c,
      years: [...kept, ...newYears],
      ...(freezes ? extensionFreeze() : NO_FREEZE),
    };
    return copy;
  }
  // waive — convert the contract to a dead-money charge (Art. VII §7). Only the
  // GUARANTEED money sticks to the team; with `stretch` it spreads as Art. VII
  // §7(d)(6) says, otherwise it books as it was scheduled. A fully
  // non-guaranteed contract washes out to a clean cut with no cap hit. The math
  // is computeWaive() so the drawer preview and the booked result never drift.
  const idx = contracts.findIndex((c) => c.playerId === m.playerId);
  if (idx < 0) return contracts;
  const c = contracts[idx]!;
  const copy = [...contracts];
  const { guaranteedTotal, straightYears, stretchedYears: spread } = computeWaive(c, contracts, m.buyout);
  if (guaranteedTotal <= 0) {
    copy.splice(idx, 1);
    return copy;
  }
  copy[idx] = {
    ...c,
    deadMoney: true,
    birdStatus: "none",
    noAggregate: undefined,
    aggregateFrom: undefined,
    ...NO_FREEZE,
    bycPriorSalary: undefined,
    tradeKickerPct: undefined,
    tradeKickerMax: undefined,
    noTradeClause: undefined,
    poisonPillExtensionSalaries: undefined,
    years: m.stretch ? spread : straightYears,
  };
  return copy;
}

/** Hard caps triggered by this session's executed moves, per team — the
 * tightest apron each team froze itself at (a triggered cap binds for the
 * rest of the league year). Sources: NT-MLE/BAE signings and sign-and-trades
 * (first apron), Taxpayer-MLE signings (second apron), and trades where a
 * sub-apron team took back MORE salary than it sent beyond what cap-room
 * absorption covers — the Expanded TPE, restriction-table row E (first
 * apron) — plus row H aggregated trade matching and row I cash trades (second
 * apron). Recomputed by replaying the ledger, so saved sessions and shared
 * ?gm= links are repaired retroactively; removing an early move un-triggers
 * caps that no longer apply. Hard caps test APRON salary — holds excluded.
 * This year's lines only; `sessionHardCapLevels` has the years they reach. */
export function sessionHardCaps(
  moves: Move[],
  base: Contract[] = BASE_CONTRACTS,
  today: string = SIM_DATE,
): Record<string, number> {
  const line: Record<string, number> = {};
  for (const [team, byYear] of Object.entries(sessionHardCapLevels(moves, base, today))) {
    const level = byYear[YEAR];
    if (level) line[team] = hardCapLine(level);
  }
  return line;
}

export type HardCapLevel = "first_apron" | "second_apron";

/* A hard cap is a LEVEL: which apron a team may not pass. The dollar figure is
 * that level's apron for the season, and it is the figure salary is compared
 * with, so both travel. They used to be converted wherever one was needed and
 * the other was in hand, each time by comparing against the apron constants.
 * These are the conversions, once. */

/** The dollar line of a hard cap this season. No cap is no line. */
export function hardCapLine(level: HardCapLevel | "none" | null | undefined): number {
  return level === "first_apron" ? C.firstApron : level === "second_apron" ? C.secondApron : Infinity;
}
/**
 * The most a team could pay a free agent with one mechanism today: what is
 * left of it, under the hard cap it would trigger and any the team already
 * has. The taxpayer mid-level needs the team to finish over the first apron
 * (Art. VII §6(f)(1)), so a team that can't get there has none of it. Until
 * Dec 30, 2026 Utah's page offered $6.1 million of it to a team capped at the
 * first apron.
 */
export function mechanismReach(m: { id: string; maxSalary: number; hardCap: HardCapLevel | null }, apron: number, hardCap = Infinity): number {
  const most = Math.max(0, Math.min(m.maxSalary, hardCap - apron, hardCapLine(m.hardCap) - apron));
  return m.id === "tpmle" && apron + most <= C.firstApron + 1 ? 0 : most;
}
/** Which apron a hard-cap line is, or null for none. */
export function hardCapLevelOf(line: number): HardCapLevel | null {
  return line === C.firstApron ? "first_apron" : line === C.secondApron ? "second_apron" : null;
}
/** "first" or "second", for a sentence. Reads a level or a line. */
export function hardCapOrdinal(cap: HardCapLevel | number): "first" | "second" {
  return (typeof cap === "number" ? hardCapLevelOf(cap) : cap) === "first_apron" ? "first" : "second";
}

/** Every session hard cap by team and Salary Cap Year, as an apron LEVEL —
 * a year whose apron amounts aren't set yet can't be a dollar line. A move
 * made between the day after the last day of the Regular Season and June 30
 * (`today` against C's calendar) that engages restriction-table rows E–J —
 * the Expanded TPE, a standing row-F TPE, aggregation, cash paid — binds
 * through the end of the NEXT Salary Cap Year too (Art. VII §2(e)(2)(ii)(B)).
 * That is how Portland's Jun 29, 2026 Morant trade capped its 2026-27. The
 * rows A–D and K caps (MLE, BAE, sign-and-trade acquisition) stay in-year. */
export function sessionHardCapLevels(
  moves: Move[],
  base: Contract[] = BASE_CONTRACTS,
  today: string = SIM_DATE,
): Record<string, Record<string, HardCapLevel>> {
  const caps: Record<string, Record<string, HardCapLevel>> = {};
  const window = postSeasonWindow(today, C);
  const thisYear = [YEAR];
  const rowsEJ = window ? [YEAR, window.subsequentYear] : thisYear;
  const capAt = (t: string, level: HardCapLevel, years: string[]) => {
    const byYear = (caps[t] ??= {});
    for (const y of years) {
      if (byYear[y] !== "first_apron") byYear[y] = level;
    }
  };
  let cs = base;
  const renounced = new Set<string>();
  for (const [i, m] of moves.entries()) {
    if (m.kind === "renounce") {
      renounced.add(m.playerId);
    } else if (m.kind === "sign") {
      if (m.mechanism === "ntmle" || m.mechanism === "bae" || m.rowD) capAt(m.teamId, "first_apron", thisYear);
      else if (m.mechanism === "tpmle") capAt(m.teamId, "second_apron", thisYear);
    } else if (m.kind === "sign_trade") {
      // Row C (§8(e)(1) acquisition) — not in rows E–J, so in-year only.
      if (m.toTeam) capAt(m.toTeam, "first_apron", thisYear);
      // Row E for the SENDER: taking back more than its (BYC-reduced)
      // outgoing means it used expanded matching — first-apron hard cap.
      if (m.senderHardCapped && m.fromTeam) capAt(m.fromTeam, "first_apron", rowsEJ);
    } else if (m.kind === "trade") {
      const teamOf = new Map(cs.filter((c) => !c.deadMoney).map((c) => [c.playerId, c.teamId]));
      const players = m.players
        .map((p) => ({ playerId: p.playerId, from: teamOf.get(p.playerId) ?? "", to: p.to }))
        .filter((p) => p.from && p.from !== p.to);
      if (players.length) {
        const teams = [...new Set(players.flatMap((p) => [p.from, p.to]))];
        const holds = holdsByTeam(freeAgentsOf(cs).filter((f) => !renounced.has(f.playerId)));
        const signedPre = new Map(
          teams.map((team) => [
            team,
            cs
              .filter((c) => c.teamId === team)
              .reduce((sum, c) => sum + currentSalary(c), 0),
          ]),
        );
        const v = validateTrade(
          leagueData(cs, moves.slice(0, i)),
          { teams, players, capHolds: holds, tpeUse: m.tpeUse, exceptionUse: m.exceptionUse, cash: m.cash, date: today },
          C,
        );
        // Rows A and B: a player acquired with the bi-annual or the
        // non-taxpayer mid-level hard-caps the team at the first apron, the
        // same as a signing with one. This year only; they are not rows E–J.
        for (const [team, use] of Object.entries(m.exceptionUse ?? {})) {
          if (ASSIGNMENT_EXCEPTIONS[use.exception].row) capAt(team, "first_apron", thisYear);
        }
        // Restriction-table row F: using a Regular-Season-arisen TPE hard-caps
        // the team at the first apron for the rest of the year. A TPE that
        // AROSE in the current offseason is exempt until after the following
        // Regular Season (§6(j)(1)(i)), so gate on the row-F flag, not merely
        // "pre-existing".
        for (const [team, use] of Object.entries(m.tpeUse ?? {})) {
          if (isRowFCapped(use) && use.amount > 0) capAt(team, "first_apron", rowsEJ);
          // Row J: one that came from a sign-and-trade caps at the second.
          if (use.signAndTrade && use.amount > 0) capAt(team, "second_apron", rowsEJ);
        }
        for (const check of v.checks) {
          if (!check.ok || !check.teamId) continue;
          if (check.ruleId === "hard_cap_second_apron_aggregation" || check.ruleId === "hard_cap_second_apron_cash") {
            capAt(check.teamId, "second_apron", rowsEJ);
          }
        }
        for (const t of v.teams) {
          const sub = t.preTradeTier !== "first_apron" && t.preTradeTier !== "second_apron";
          // TPE-absorbed salary uses no matching at all — row E only cares
          // about what ran through the expanded formula.
          const matchable = matchableIncoming(t);
          // Matched in parts, one of them past what a standard exception
          // allows: that part used the expanded one, whatever the totals say.
          if (usesExpandedPiece(t)) {
            capAt(t.teamId, "first_apron", rowsEJ);
            continue;
          }
          // The $250,000 a standard exception allows is not row E either; a
          // team the taxpayer mid-level bars has nothing else.
          if (!sub || t.noExpanded || matchable <= t.outgoingSalary + 1) continue;
          // Absorbing into genuine cap room (§6(j)(1)(v)) triggers no cap; the
          // expanded formula (row E) does. Assume the team takes the cap-free
          // route whenever room covers the whole incoming.
          const absorption =
            Math.max(0, C.salaryCap - (signedPre.get(t.teamId) ?? t.preTradeSalary) - (holds[t.teamId] ?? 0)) +
            t.outgoingCapSalary +
            250_000;
          if (matchable > absorption + 1) capAt(t.teamId, "first_apron", rowsEJ);
        }
      }
    }
    cs = applyMove(cs, m);
  }
  return caps;
}

/* ------------------- Feed-derived offseason team state ------------------- */

export interface TeamFeedState {
  roomTeam: boolean;
  /** Dollars already spent from each exception by REAL July moves. */
  consumed: Partial<Record<MechanismId, number>>;
  /** Hard cap already triggered in-world, as a dollar line (or Infinity). */
  hardCap: number;
  /** What triggered the in-world cap ("Walker Kessler sign-and-trade"). */
  hardCapSource?: string;
  /** Reported-but-unfiled cap relief, when the team's books need it to close.
   * `short` is the only part any page shows; the rest is provenance. */
  pendingRelief?: { short: string; text: string; source: string; asOf: string };
  /** Lowercased FA names whose holds the real offseason forced off the books. */
  forcedRenounced: Set<string>;
}

const NO_FEED_STATE: TeamFeedState = {
  roomTeam: false,
  consumed: {},
  hardCap: Infinity,
  forcedRenounced: new Set(),
};

/** How this team's July ACTUALLY happened, per the audited feed state —
 * room usage kills the MLEs/BAE for the year (§6(n)(1), §6(g)(3)), feed
 * signings consume exceptions, S&T/MLE acquisitions freeze hard caps, and
 * demonstrated room spending implies the holds it required were renounced. */
export function feedStateOf(team: string): TeamFeedState {
  const raw = FEED_TEAM_STATE[team];
  if (!raw) return NO_FEED_STATE;
  const consumed: Partial<Record<MechanismId, number>> = {};
  if (raw.roomMleUsed) consumed.room_mle = raw.roomMleUsed;
  if (raw.consumedNtmle) consumed.ntmle = raw.consumedNtmle;
  if (raw.consumedTpmle) consumed.tpmle = raw.consumedTpmle;
  if (raw.consumedBae) consumed.bae = raw.consumedBae;
  return {
    roomTeam: raw.operatedUnderCap ?? false,
    consumed,
    hardCap: hardCapLine(raw.inWorldHardCap),
    hardCapSource: raw.hardCapSource,
    pendingRelief: raw.pendingRelief,
    forcedRenounced: new Set((raw.forcedRenounced ?? []).map((n) => n.toLowerCase())),
  };
}

/** Exception dollars spent by THIS SESSION's sign moves for a team. */
export function sessionExceptionUse(
  moves: Move[],
  team: string,
): Partial<Record<MechanismId, number>> {
  const used: Partial<Record<MechanismId, number>> = {};
  for (const m of moves) {
    if (m.kind === "sign" && m.teamId === team && m.mechanism) {
      used[m.mechanism] = (used[m.mechanism] ?? 0) + m.salary;
    }
    // A contract taken into an exception by trade spends it like a signing:
    // "sign and/or acquire by assignment one (1) or more Player Contracts
    // that, in the aggregate" fit the amount (Art. VII §6(e)(1)).
    const viaTrade = m.kind === "trade" ? m.exceptionUse?.[team] : undefined;
    if (viaTrade) used[viaTrade.exception] = (used[viaTrade.exception] ?? 0) + viaTrade.charged;
  }
  return used;
}

/** Feed + session exception consumption, merged for spendingPower. */
export function consumedFor(
  moves: Move[],
  team: string,
): Partial<Record<MechanismId, number>> {
  const out: Partial<Record<MechanismId, number>> = { ...feedStateOf(team).consumed };
  const session = sessionExceptionUse(moves, team);
  for (const [k, v] of Object.entries(session)) {
    const id = k as MechanismId;
    out[id] = (out[id] ?? 0) + (v ?? 0);
  }
  // Over the first apron since: what it spent was the taxpayer mid-level.
  if (FEED_TEAM_STATE[team]?.midLevelWithinTaxpayer && taxpayerMidLevelUses(moves)[team]) {
    out.tpmle = (out.tpmle ?? 0) + (out.ntmle ?? 0);
    delete out.ntmle;
  }
  return out;
}

/**
 * Everything `spendingPower` needs to size a team's exceptions on the sim's
 * day: what has been spent, how much of that was spent today on the board,
 * and the date. After the trade deadline an unused mid-level or bi-annual is
 * smaller by the day (Art. VII §6(n)(4)); what the session spends comes off
 * what is left. And whether last season's use of the bi-annual leaves the team
 * without one this season (§6(d)(3)).
 */
export function exceptionClock(
  moves: Move[],
  team: string,
): {
  consumed: Partial<Record<MechanismId, number>>;
  consumedOnDate: Partial<Record<MechanismId, number>>;
  date: string;
  usedBiAnnualLastYear: boolean;
} {
  return {
    consumed: consumedFor(moves, team),
    consumedOnDate: sessionExceptionUse(moves, team),
    date: SIM_DATE,
    usedBiAnnualLastYear: biAnnualBarFor(team, YEAR) != null,
  };
}

/** Every team with no bi-annual this season because it used last season's. */
export const BI_ANNUAL_BARRED = TEAM_IDS.flatMap((t) => biAnnualBarFor(t, YEAR) ?? []);

/* ---------------------- Traded-player exceptions ------------------------- */

export interface TpeSlot {
  team: string;
  /** Dollars still absorbable. */
  amount: number;
  /** "Kennard TPE" style display label (originating player). */
  label: string;
  /** Standing before this session — governs §6(n)(2) room renunciation. */
  preExisting: boolean;
  /** Restriction-table row F applies: using it can't leave the team over the
   * first apron and hard-caps it there. True for Regular-Season-arisen TPEs;
   * false for current-offseason-arisen ones (row-F dormant until after the
   * following Regular Season) and session-minted ones. See {@link isRowFCapped}. */
  firstApronCap: boolean;
  /** Restriction-table row J applies: it arose from a sign-and-trade, so using
   * it can't leave the team over the second apron and hard-caps it there. */
  signAndTrade?: boolean;
  expires: string;
}

/** Whether a standing exception came from sending `player` out in a
 * sign-and-trade: the feed has him signing with this team "as part of a
 * Sign-and-Trade" in the week before the exception arose. */
function fromSignAndTrade(player: string, team: string, arose: string): boolean {
  return TRANSACTIONS.some((t) => {
    if (t.type !== "Signing" || !/Sign-and-Trade/i.test(t.detail) || normName(t.player) !== normName(player)) return false;
    const days = (Date.parse(arose) - Date.parse(feedIso(t.date))) / 864e5;
    return days >= 0 && days <= 7 && new RegExp(`contract with [^(]*\\(${team}\\)`).test(t.detail);
  });
}

/** Each team's usable TPEs right now: the dual-source real ledger (minus
 * expiry, minus §6(n)(2) — a team that used cap room renounced its standing
 * TPEs) plus TPEs minted by this session's own uneven trades, minus what
 * this session's trades have already absorbed. Sorted largest-first. */
export function tpeLedger(moves: Move[]): Record<string, TpeSlot[]> {
  const out: Record<string, TpeSlot[]> = {};
  const add = (slot: TpeSlot) => (out[slot.team] ??= []).push(slot);

  for (const r of TRADE_EXCEPTIONS) {
    if (r.expires < DATA_AS_OF) continue; // expired before the data's date
    if (feedStateOf(r.team).roomTeam) continue; // renounced with the room
    // Row F(ii): a Standard TPE lives exactly a year, so it arose on its
    // expiry minus a year. If that arise date lands in the CURRENT offseason
    // (after ROW_F_ATTACHED_THROUGH), its first-apron hard cap hasn't
    // attached yet — it only does after the following (2026-27) Regular
    // Season. Earlier-arisen TPEs (prior Regular Season, or a prior offseason
    // whose Regular Season already ended) are row-F restricted now.
    const arose = `${Number(r.expires.slice(0, 4)) - 1}${r.expires.slice(4)}`;
    add({
      team: r.team,
      amount: r.amount,
      label: `${r.player} TPE`,
      preExisting: true,
      firstApronCap: arose <= ROW_F_ATTACHED_THROUGH,
      ...(fromSignAndTrade(r.player, r.team, arose) ? { signAndTrade: true } : {}),
      expires: r.expires,
    });
  }

  // Session-minted: a trade leg that sends out more than it takes back can
  // leave a standard TPE behind. v1 approximation: the exception is capped
  // by the largest single outgoing salary (a standard TPE replaces ONE
  // traded player), usable for a year.
  let cs = BASE_CONTRACTS;
  for (const m of moves) {
    if (m.kind === "sign" && (m.mechanism === "cap_room" || m.mechanism === "room_mle")) {
      // §6(n)(2): using cap room in the SESSION renounces the team's standing
      // exceptions — pre-existing TPEs die from this point on.
      if (out[m.teamId]) {
        out[m.teamId] = out[m.teamId]!.filter((s) => !s.preExisting);
      }
      cs = applyMove(cs, m);
    } else if (m.kind === "trade") {
      // Consumption FIRST, against the pre-trade ledger — a trade can't spend
      // the TPE it is itself minting. Slots matching the plan's preExisting
      // kind go first (that's what the auto-fit actually chose).
      for (const [team, use] of Object.entries(m.tpeUse ?? {})) {
        let left = use.amount;
        const slots = [...(out[team] ?? [])].sort(
          (a, b) =>
            Number(b.preExisting === use.preExisting) - Number(a.preExisting === use.preExisting) ||
            b.amount - a.amount,
        );
        for (const slot of slots) {
          if (left <= 0) break;
          const bite = Math.min(slot.amount, left);
          slot.amount -= bite;
          left -= bite;
        }
      }
      const salaryOf = new Map(
        cs.filter((c) => !c.deadMoney).map((c) => [c.playerId, { s: salaryForYear(c, YEAR), sent: outgoingTradeSalary(c, C, m.day === "deadline" ? CALENDAR.tradeDeadline : SIM_DATE), t: c.teamId, n: c.playerName }]),
      );
      const perTeam: Record<string, { out: number; in: number; largest: number; largestName: string }> = {};
      for (const p of m.players) {
        const row = salaryOf.get(p.playerId);
        if (!row || row.t === p.to) continue;
        const from = (perTeam[row.t] ??= { out: 0, in: 0, largest: 0, largestName: "" });
        // Money he isn't guaranteed and hasn't earned makes no exception either
        // (Art. VII §6(j)(6)): it is measured on what he counts for going out.
        from.out += row.sent;
        if (row.sent > from.largest) {
          from.largest = row.sent;
          from.largestName = row.n;
        }
        const to = (perTeam[p.to] ??= { out: 0, in: 0, largest: 0, largestName: "" });
        to.in += row.s;
      }
      for (const [team, agg] of Object.entries(perTeam)) {
        const minted = Math.min(agg.largest, agg.out - agg.in);
        if (minted > 500_000) {
          add({
            team,
            amount: minted,
            label: `${shortPlayerName(agg.largestName)} TPE (this session)`,
            preExisting: false,
            firstApronCap: false, // arose this cap year: row F is dormant until its Regular Season ends
            expires: isoPlusMonths(SIM_DATE, 12),
          });
        }
      }
      cs = applyMove(cs, m);
    } else {
      cs = applyMove(cs, m);
    }
  }

  for (const team of Object.keys(out)) {
    out[team] = out[team]!.filter((s) => s.amount > 250_000).sort((a, b) => b.amount - a.amount);
    if (!out[team]!.length) delete out[team];
  }
  return out;
}

/** Pick a TPE plan that legalizes failing legs: for each team whose matching
 * fails, absorb its LARGEST incoming players into a usable TPE until the
 * remainder fits the matching ceiling. Row-F aware: when the team would
 * finish above the first apron, row-F-restricted exceptions are off the table
 * (§2(e) row F) and only row-F-dormant TPEs — current-offseason-arisen and
 * same-offseason-minted — are tried. Candidates are attempted largest-first
 * until one covers enough. Returns undefined when no TPE helps. */
export function fitTpePlan(
  verdictTeams: {
    teamId: string;
    incomingSalary: number;
    maxIncomingAllowed: number;
    postTradeSalary: number;
  }[],
  incomingByTeam: Record<string, { playerId: string; salary: number }[]>,
  ledger: Record<string, TpeSlot[]>,
): Record<string, TpeUse> | undefined {
  const plan: Record<string, TpeUse> = {};
  for (const t of verdictTeams) {
    if (t.incomingSalary <= t.maxIncomingAllowed + 1) continue;
    const overFirstApron = t.postTradeSalary > C.firstApron + 1;
    const overSecondApron = t.postTradeSalary > C.secondApron + 1;
    const candidates = (ledger[t.teamId] ?? []).filter(
      (s) => (!overFirstApron || !isRowFCapped(s)) && (!overSecondApron || !s.signAndTrade),
    );
    const incoming = [...(incomingByTeam[t.teamId] ?? [])].sort((a, b) => b.salary - a.salary);
    for (const tpe of candidates) {
      let absorbed = 0;
      for (const p of incoming) {
        if (t.incomingSalary - absorbed <= t.maxIncomingAllowed + 1) break;
        if (absorbed + p.salary > tpe.amount + 250_000) continue; // whole players only
        absorbed += p.salary;
      }
      if (absorbed > 0 && t.incomingSalary - absorbed <= t.maxIncomingAllowed + 1) {
        plan[t.teamId] = {
          amount: absorbed,
          preExisting: tpe.preExisting,
          firstApronCap: tpe.firstApronCap,
          ...(tpe.signAndTrade ? { signAndTrade: true } : {}),
          label: tpe.label,
        };
        break;
      }
    }
  }
  return Object.keys(plan).length ? plan : undefined;
}

/* ------------- Signing exceptions that take a contract by trade ---------- */

/** One team's use of a signing exception in a trade, as the board records
 * it: what the engine judges, plus what it cost the exception. */
export type ExceptionPlan = ExceptionUse & { charged: number };

export interface ExceptionSlot {
  exception: AssignmentException;
  /** Dollars of it left on the day. */
  available: number;
}

export const EXCEPTION_LABEL: Record<AssignmentException, string> = {
  ntmle: "non-taxpayer mid-level",
  room_mle: "room mid-level",
  bae: "bi-annual",
};

/**
 * The exceptions a team could take a contract into on `date`, with what is
 * left of each. Sized by `spendingPower`, the same call the signing drawer
 * makes, so a trade and a signing never see two different amounts: a room
 * team has the room mid-level and nothing else (Art. VII §6(g)(3)), and what
 * July spent stays spent.
 *
 * Two things a trade adds. The taxpayer mid-level cannot acquire (§6(f)(1)
 * says "sign"), and a team that has signed a player with it may not make a
 * row A or B transaction at all (§2(e)(2)(iii)(B)). And each of these expires
 * at the start of the team's last regular-season game, so there is nothing to
 * use once the season is over.
 *
 * The bi-annual comes last. It takes a contract with two seasons left at most
 * (§6(d)(2)), and using any of it costs the team next season's as well
 * (§6(d)(3)), so it is reached for only when the non-taxpayer mid-level can't
 * do the job. A team that used one last season has none: `exceptionClock`
 * says so and `spendingPower` leaves it out.
 */
export function assignmentSlots(data: LeagueData, team: string, moves: Move[], holds: number, date: string): ExceptionSlot[] {
  if (postSeasonWindow(date, C)) return [];
  const clock = exceptionClock(moves, team);
  const power = spendingPower(teamSalary(data, team) + holds, C, {
    apronSalary: apronTeamSalary(data, team, C),
    roomTeam: feedStateOf(team).roomTeam,
    ...clock,
    date,
  });
  const order: AssignmentException[] = ["room_mle", "ntmle", "bae"];
  return order.flatMap((exception) => {
    const m = power.mechanisms.find((x) => x.id === exception);
    if (!m) return [];
    return [{ exception, available: m.maxSalary }];
  });
}

/**
 * Pick the exception use that legalizes a failing leg: for each team whose
 * matching fails, the cheapest set of whole incoming contracts that one of
 * its exceptions can take (size, remaining term, and the first apron where
 * the exception sets one) so that the rest fits its matching limit. A team a
 * traded-player exception already covers is left alone. Returns undefined
 * when no exception helps.
 */
export function fitExceptionPlan(
  verdictTeams: { teamId: string; incomingSalary: number; tpeAbsorbed?: number; maxIncomingAllowed: number; postTradeSalary: number }[],
  incoming: (team: string) => Contract[],
  slotsOf: (team: string) => ExceptionSlot[],
  date?: string,
): Record<string, ExceptionPlan> | undefined {
  const plan: Record<string, ExceptionPlan> = {};
  for (const t of verdictTeams) {
    if ((t.tpeAbsorbed ?? 0) > 0 || t.incomingSalary <= t.maxIncomingAllowed + 1) continue;
    const need = t.incomingSalary - t.maxIncomingAllowed;
    const arriving = incoming(t.teamId).slice(0, 12);
    for (const slot of slotsOf(t.teamId)) {
      const spec = ASSIGNMENT_EXCEPTIONS[slot.exception];
      if (spec.row && t.postTradeSalary > C.firstApron + 1) continue;
      const fits = arriving
        .filter((k) => remainingSeasons(k, YEAR) <= spec.maxRemainingSeasons)
        .map((k) => ({ id: k.playerId, charge: assignmentCharge(k, C, date), matching: arrivalSalary(k, C, date) }));
      let best: { ids: string[]; charged: number } | null = null;
      for (let mask = 1; mask < 1 << fits.length; mask++) {
        const picked = fits.filter((_, i) => mask & (1 << i));
        const charged = picked.reduce((n, x) => n + x.charge, 0);
        if (charged > slot.available + 1) continue;
        if (picked.reduce((n, x) => n + x.matching, 0) < need - 1) continue;
        if (!best || charged < best.charged) best = { ids: picked.map((x) => x.id), charged };
      }
      if (best) {
        plan[t.teamId] = { exception: slot.exception, playerIds: best.ids, available: slot.available, charged: best.charged };
        break;
      }
    }
  }
  return Object.keys(plan).length ? plan : undefined;
}

/**
 * Judge a trade, and where a leg fails as one sum try, in order:
 *
 *   1. a standing traded-player exception, which needs no matching and often
 *      sets no hard cap. This is tried too when the sum matches but the team
 *      may not make it (a player acquired inside two months, a team over the
 *      second apron, one that would finish over the first apron with more
 *      than it sent): a player taken into an exception is matched to nobody;
 *   2. the team's players matched in parts (Art. VII §6(j)(1); the engine's
 *      `splitSide`), which costs no exception but caps the team at the first
 *      apron;
 *   3. a signing exception that can take the contract by assignment.
 *
 * One place, so the board and a shared link reach for the same thing in the
 * same order. A plan is kept only if the trade is better for it.
 */
export function judgeWithExceptions(data: LeagueData, proposed: Trade, moves: Move[]): { trade: Trade; verdict: TradeVerdict } {
  let trade = proposed;
  const failsMatching = (v: TradeVerdict) => v.violations.some((x) => x.ruleId === "salary_matching");
  // Salaries that match only as a sum the team may not make. A player taken
  // into an exception needs no matching, so nothing is combined for him.
  const NO_SUM = new Set(["no_aggregate", "second_apron_no_aggregation", "minimum_traded_player_aggregation"]);
  const asOneSum = validateTrade(data, { ...proposed, oneSum: true }, C);
  if (asOneSum.legal) return { trade, verdict: asOneSum };
  let verdict = asOneSum;

  const arriving = (team: string) =>
    trade.players.filter((p) => p.to === team && p.from !== team).flatMap((p) => data.contracts.find((c) => c.playerId === p.playerId) ?? []);
  const incomingByTeam: Record<string, { playerId: string; salary: number }[]> = {};
  for (const team of trade.teams) incomingByTeam[team] = arriving(team).map((c) => ({ playerId: c.playerId, salary: currentSalary(c) }));
  const cantSum = new Set(asOneSum.violations.flatMap((x) => (NO_SUM.has(x.ruleId) && x.teamId ? [x.teamId] : [])));
  // A team that takes back more than it sends and would finish over the first
  // apron (row E). It may still take back what it sent, and an exception can
  // hold the rest: one that arose this offseason sets no hard cap.
  const overRowE = new Set(asOneSum.violations.flatMap((x) => (x.ruleId === "hard_cap_first_apron" && x.teamId ? [x.teamId] : [])));
  const largestOut = (team: string) =>
    Math.max(
      0,
      ...trade.players
        .filter((p) => p.from === team && p.to !== team)
        .flatMap((p) => data.contracts.find((c) => c.playerId === p.playerId && !c.deadMoney) ?? [])
        .map((c) => outgoingTradeSalary(c, C, trade.date)),
    );
  const ledger = tpeLedger(moves);
  // What a team that can't combine may take back without an exception: one
  // player's worth, and if that isn't enough, nothing.
  const planWith = (ceiling: (team: string) => number) =>
    fitTpePlan(
      asOneSum.teams.map((t) => ({
        ...t,
        maxIncomingAllowed: Math.min(
          t.maxIncomingAllowed,
          cantSum.has(t.teamId) ? ceiling(t.teamId) : Infinity,
          overRowE.has(t.teamId) ? t.outgoingSalary : Infinity,
        ),
      })),
      incomingByTeam,
      ledger,
    );
  const plans = failsMatching(asOneSum) || cantSum.size || overRowE.size ? [planWith(largestOut), ...(cantSum.size ? [planWith(() => 0)] : [])] : [];
  for (const plan of plans) {
    if (!plan) continue;
    const withTpe = validateTrade(data, { ...proposed, tpeUse: plan, oneSum: true }, C);
    if (withTpe.legal) return { trade: { ...proposed, tpeUse: plan }, verdict: withTpe };
  }
  const tpePlan = failsMatching(asOneSum) ? plans[0] : undefined;
  const inParts = validateTrade(data, proposed, C);
  if (inParts.legal) return { trade: proposed, verdict: inParts };
  verdict = inParts;
  if (tpePlan) {
    trade = { ...proposed, tpeUse: tpePlan };
    verdict = validateTrade(data, trade, C);
  }
  if (!failsMatching(verdict)) return { trade, verdict };

  const date = trade.date ?? SIM_DATE;
  const exceptionPlan = fitExceptionPlan(verdict.teams, arriving, (team) =>
    assignmentSlots(data, team, moves, trade.capHolds?.[team] ?? 0, date),
    trade.date,
  );
  if (exceptionPlan) {
    const withIt = { ...trade, exceptionUse: exceptionPlan };
    const retry = validateTrade(data, withIt, C);
    if (retry.violations.length < verdict.violations.length) {
      trade = withIt;
      verdict = retry;
    }
  }
  return { trade, verdict };
}

/* ------------------------ Structured rule findings ----------------------- */

/** The drafts whose picks can be traded: the next seven, no further. Written
 * once, in the data package, beside the pick ledger it bounds. */
export const PICK_YEARS = TRADEABLE_DRAFT_YEARS;

export interface StepienFinding {
  team: string;
  /** The consecutive uncovered years that trip the rule. */
  pair: [number, number];
  /** The year in the pair this trade's own outgoing pick created (if any). */
  offendingYear?: number;
  selectedOutgoingYears: number[];
  /** Real-world encumbrances inside the pair — the "already gone" side. */
  encumbered: { year: number; counterparty: string; status: string }[];
  /** Rendered sentence naming the actual picks, not just the rule. */
  message: string;
}

/** Explain a Stepien violation with the ACTUAL picks involved: which year is
 * already encumbered in the real world, and which outgoing pick in THIS deal
 * creates the consecutive gap. */
export function stepienFindingFor(
  team: string,
  uncoveredYears: number[],
  selectedOutgoingYears: number[] = [],
): StepienFinding | null {
  const sorted = [...uncoveredYears].sort((a, b) => a - b);
  let pair: [number, number] | null = null;
  for (let i = 0; i + 1 < sorted.length; i++) {
    if (sorted[i + 1] === sorted[i]! + 1) {
      pair = [sorted[i]!, sorted[i + 1]!];
      break;
    }
  }
  if (!pair) return null;
  const encumbered = pair
    .map((y) => ({ y, e: lockedFirstEncumbrance(team, y) }))
    .filter((x) => x.e)
    .map((x) => ({ year: x.y, counterparty: x.e!.counterparty, status: x.e!.status }));
  const offendingYear = pair.find((y) => selectedOutgoingYears.includes(y));
  const name = teamMeta(team).name;
  const poss = name.endsWith("s") ? `${name}'` : `${name}'s`;
  let message: string;
  if (encumbered.length && offendingYear !== undefined) {
    const e = encumbered[0]!;
    // A forfeited first has no counterparty and is never coming back — say
    // so, rather than "owed to the league" as if the league might send it home.
    const gone =
      e.status === "forfeited"
        ? `${poss} ${e.year} first was forfeited to the league`
        : `${poss} ${e.year} first is already owed to ${e.counterparty}${
            e.status === "protected" ? " (protected — it may not convey, so it can't be counted)" : ""
          }`;
    message = `${gone}; trading the ${offendingYear} first leaves ${pair[0]} and ${pair[1]} both uncovered (Stepien rule).`;
  } else if (offendingYear !== undefined) {
    message = `Trading the ${offendingYear} first leaves ${name} without a first in ${pair[0]} and ${pair[1]} — consecutive future drafts (Stepien rule).`;
  } else {
    message = `${name} would be without a first-round pick in consecutive future drafts (${pair[0]} and ${pair[1]} — Stepien rule).`;
  }
  return { team, pair, offendingYear, selectedOutgoingYears, encumbered, message };
}

export interface HardCapDetail {
  line: number;
  /** "session" = a move made in this sim (undoable); "real" = the team's
   * actual July moves (baked in — undoing sim moves won't help). */
  source: "session" | "real";
  label?: string;
}

/** The binding hard cap for a team with its provenance — session moves vs
 * the real July. When both bind at the same line, the REAL one wins the
 * label: you can't undo reality. */
export function hardCapDetailFor(team: string, sessionLine: number): HardCapDetail | null {
  const feed = feedStateOf(team);
  const line = Math.min(sessionLine, feed.hardCap);
  if (!Number.isFinite(line)) return null;
  if (feed.hardCap <= sessionLine) {
    return { line, source: "real", label: feed.hardCapSource };
  }
  return { line, source: "session" };
}
