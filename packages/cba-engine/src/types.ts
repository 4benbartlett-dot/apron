/**
 * Core domain types for the Apron CBA engine.
 *
 * Design principle: a team's salary, apron tier, and room are NEVER stored —
 * they are always *derived* from the set of contracts via pure functions. This
 * keeps the engine deterministic and replayable: same contracts + same
 * league-year constants => same cap sheet, always.
 */

export type GuaranteeType =
  | "full"
  /** Some of the season is guaranteed: `guaranteed` says how much. */
  | "partial"
  | "non_guaranteed"
  | "team_option"
  | "player_option"
  /** A player option and a team option on the same season: either side can
   * pick it up, and he is a free agent only if both pass (Keon Ellis's
   * 2027-28, Pritchard's 2029-30). Hoops Rumors, Jul 1 and Oct 13, 2026. */
  | "mutual_option";

export interface ContractYear {
  /** e.g. "2025-26" */
  leagueYear: string;
  /** Base salary / cap hit for this league year, in dollars. */
  salary: number;
  guarantee: GuaranteeType;
  /** How much of the season is guaranteed, when it isn't all of it: $2,000,000
   * of Duncan Robinson's $15,992,957, $3,136,364 of Buddy Hield's $10,097,560
   * player option. Omitted = all of it, or none on a `non_guaranteed` season. */
  guaranteed?: number;
  /** The first day (ISO) the rest becomes guaranteed if he is still under
   * contract, where the contract sets one. This season has a day of its own
   * for everybody (`seasonGuaranteedFrom`), so it is here only when earlier. */
  fullOn?: string;
  /** What the season pays him, when that is more than it counts for: a
   * one-year veteran minimum counts at the two-year figure and the league pays
   * the rest (Art. VII §3(f)). What he has earned is a share of this. */
  pays?: number;
  /**
   * Performance bonuses excluded from Salary under Art. VII §3(d). They are
   * not part of ordinary Team Salary, but Art. VII §2(e)(1)(i) adds them back
   * for Apron Team Salary.
   */
  excludedPerformanceBonus?: number;
  /**
   * Salary value for traded-player-exception matching when the CBA deems a
   * different amount than the cap hit. Omitted = use `salary`. Money that isn't
   * guaranteed is not written here: it changes by the day, and only for the
   * team sending the player (`outgoingTradeSalary`).
   */
  tradeSalary?: number;
  /** Informational bonus split for max/SRPE helpers. `salary` should still be
   * the cap Salary amount after likely/unlikely treatment. */
  likelyBonus?: number;
  unlikelyBonus?: number;
  /** The figure is a third-party ESTIMATE, not a filed salary — a deal
   * written as a percentage of a future cap (Wembanyama's, Mitchell's), or
   * one whose structure was never reported (Shead's). Counted like any other
   * season; anything that would turn on its exact shape says so. */
  estimated?: boolean;
}

/** A player's re-signing rights with their current team. */
export type BirdStatus = "bird" | "early_bird" | "non_bird" | "none";

export interface Contract {
  playerId: string;
  playerName: string;
  /** Team that currently holds the contract. */
  teamId: string;
  years: ContractYear[];
  /** Days of the current Regular Season this contract's current-year salary
   * covers, when that is fewer than all of them: a contract signed after
   * opening night pays by the day (Art. I §1(kk)(ii)). Absent = the whole
   * season. A waive of a non-guaranteed contract needs it to count the days
   * the player has been paid for. */
  paidDays?: number;
  /** Trade bonus as a fraction of what is left to be earned, 0..0.15. */
  tradeKickerPct?: number;
  /** The most the bonus can be, in dollars, where the contract sets one:
   * Podziemski's is 15% or $1 million, whichever is less. */
  tradeKickerMax?: number;
  /** The bonus the trade being replayed is known to have paid this season. */
  tradeBonusPaid?: number;
  /** The part of each season's salary that is a trade bonus already paid. The
   * cap counts it; it isn't pay he still has to earn. */
  bonusInSalary?: Record<string, number>;
  /** The share of the cap his contract started at, when it is more than his
   * years of service allow: 0.3 for Edwards, a Higher Max rookie extension.
   * It raises the ceiling on a trade bonus (Art. II §7(f)(i)). */
  maxSalaryPct?: number;
  noTradeClause?: boolean;
  birdStatus?: BirdStatus;
  /** The exception/mechanism used to sign the deal (informational for now). */
  signedUsing?: string;
  /** Years of NBA service for minimum salary, max salary, two-way, and apron addback rules. */
  yearsOfService?: number;
  /** True for a Standard NBA Contract signed by a free agent. Used for the 0/1-YOS apron/tax addback. */
  signedAsFreeAgent?: boolean;
  /** True for two-way contracts, which have their own roster/compensation rules and do not create TPEs. */
  twoWay?: boolean;
  /** True when this contract is at the player's applicable minimum salary. */
  minimumSalary?: boolean;
  /** A waived/stretched cap charge: counts toward team salary and aprons,
   * but the player is not on the roster — not tradeable, not extendable,
   * never a free agent of this team. */
  deadMoney?: boolean;
  /**
   * If set, the player currently cannot be traded, with this human reason
   * (e.g. a free agent signed this offseason is trade-restricted until Dec 15).
   * A player extended rather than re-signed via Bird stays trade-eligible.
   */
  restriction?: string;
  /** First day (ISO) `restriction` no longer applies: a trade dated that day
   * or later may include him. Absent = restricted whatever the date. */
  tradeableFrom?: string;
  /** The rule behind `restriction`, cited on the verdict. */
  restrictionCite?: string;
  /** A matched offer sheet's team, which may not acquire him for a year even
   * with his consent (Art. XI §5(j)), until `notTradeableToUntil`. */
  notTradeableTo?: string;
  notTradeableToUntil?: string;
  /** He can veto a trade, and why (a no-trade clause, a matched offer sheet,
   * a one-year Bird re-sign under Art. VII §8(b)). Not a block: with his
   * consent the trade is legal. */
  vetoReason?: string;
  /**
   * True if the player was acquired this offseason — they cannot be aggregated
   * with other salaries in a trade for two months after being acquired.
   */
  noAggregate?: boolean;
  /** First day (ISO) `noAggregate` lifts: two months after the trade
   * (Art. VII §6(j)(4)(i)). Absent = for the whole session. */
  aggregateFrom?: string;
  /**
   * If set, the player is a Base-Year Compensation player (re-signed via Bird
   * with a >20% raise, then traded the same league year). For the SENDING team's
   * salary matching his outgoing value is max(50% of current salary, this prior
   * salary); the acquiring team still counts his full salary.
   */
  bycPriorSalary?: number;
  /**
   * Rookie-scale extension salaries for the poison-pill window: after the
   * extension is signed but before it takes effect, the sender uses the current
   * salary while the acquirer uses the average of current + extension salaries
   * for room/matching purposes (Art. VII §8(g)).
   */
  poisonPillExtensionSalaries?: number[];
}

export interface Team {
  /** Tricode, e.g. "BOS". */
  id: string;
  name: string;
  conference?: "East" | "West";
}

/** A snapshot of the league for a single league year. */
export interface LeagueData {
  leagueYear: string;
  teams: Team[];
  contracts: Contract[];
  /** Teams that have signed a player with the Taxpayer Mid-Level Salary
   * Exception this Salary Cap Year. From that day until the year ends they may
   * not make a transaction in rows A through F of the Transaction Restrictions
   * Table, whatever their payroll (Art. VII §2(e)(2)(iii)(B)): no bi-annual or
   * non-taxpayer mid-level, no player by sign-and-trade, no player released
   * this season from more than the mid-level, no expanded matching, and no
   * traded-player exception left from last season. */
  taxpayerMidLevel?: Record<string, TaxpayerMidLevelUse>;
}

/** One team's signing with the taxpayer mid-level. */
export interface TaxpayerMidLevelUse {
  /** The day he signed (ISO). A trade dated before it is not barred. */
  on: string;
  /** Who was signed with it, for the ruling to name. */
  player?: string;
}

/**
 * A team's salary position relative to the four CBA thresholds. Each tier is a
 * superset of the restrictions of the tier below it.
 */
export type ApronTier =
  | "below_cap"
  | "over_cap"
  | "taxpayer"
  | "first_apron"
  | "second_apron";

/** Per-league-year dollar constants. Reset every July; never hard-code inline. */
export interface LeagueConstants {
  leagueYear: string;
  /** False = projection (e.g. 2026-27 before the official cap memo). */
  official: boolean;

  salaryCap: number;
  /** Minimum team salary / cap floor (90% of cap). */
  minTeamSalary: number;
  luxuryTaxLine: number;
  firstApron: number;
  secondApron: number;

  nonTaxpayerMLE: number;
  taxpayerMLE: number;
  roomMLE: number;
  biAnnualException: number;

  /**
   * CBA "estimated average player salary" for the season — used for the Early
   * Bird alternative (105% of this figure). This is a separately published,
   * BRI-derived number (NOT a fixed fraction of the cap); the value here is an
   * approximation until the official figure is confirmed each year.
   */
  estimatedAverageSalary: number;

  /** First-year maximum salary by years-of-service tier. */
  maxSalary: { "0-6": number; "7-9": number; "10+": number };

  /** Expanded traded-player matching (Art. VII §6(j)(1)(iv)):
   * max( min(200%·out + addOn, out + escalatedFlatAddOn), 125%·out + addOn ). */
  tradeMatch: {
    /** Flat $250,000 allowance — NOT indexed to cap growth. */
    addOn: number;
    /** The "$7.5M" middle-band add-on, escalated by capGrowth since 2023-24:
     * $7,500,000 × (current cap ÷ $136,021,000 [2023-24 cap]). */
    escalatedFlatAddOn: number;
  };

  /** Minimum salary by years of service (0..10, where 10 = "10+"). */
  minimumSalaries: Record<number, number>;
  /** The whole Minimum Annual Salary Scale for contracts signed this season
   * (Art. I §1(jj), Exhibit C): by years of service, the minimum for the
   * contract's first season, its second, and so on. */
  minimumScale?: Record<number, readonly number[]>;

  /** The dates the league year turns on. Omitted = date-gated rules
   * (§2(e)(2)(ii)) never fire, which is the pre-calendar behavior. */
  calendar?: SeasonCalendar;
}

/** Key dates of a league year, as ISO yyyy-mm-dd strings. */
export interface SeasonCalendar {
  /** Last day of the Regular Season. From the next day through
   * `capYearEnd`, Art. VII §2(e)(2)(ii) carries restriction-table rows E–J
   * into the Subsequent Salary Cap Year. */
  regularSeasonEnd: string;
  /** Last day of the Salary Cap Year (June 30). */
  capYearEnd: string;
}

/**
 * Every date a league year turns on, as ISO yyyy-mm-dd strings. The two in
 * {@link SeasonCalendar} are enough for the post-season window; these are the
 * rest, and together they are the only place a league date is written down.
 * `leaguePhaseOn` (constants/calendar.ts) turns a date into a
 * {@link LeaguePhase}; rules and copy ask for the phase, not for a date.
 */
export interface LeagueCalendar extends SeasonCalendar {
  leagueYear: string;
  /** Free-agent negotiations open (June 30, 6 p.m. ET): the year's first business. */
  leagueYearOpens: string;
  /** First day of training camp. */
  campOpens: string;
  /** First day of the Regular Season. */
  openingNight: string;
  /** Dec. 15: most summer free-agent signings become tradeable (Art. VII
   * §8(d)(ii)), and from here through the deadline the minimum-player
   * aggregation limit is off (§6(j)(4)(ii)). */
  dec15: string;
  /** Jan. 10: every contract still on a roster is guaranteed for the season.
   * A waiver takes two days, so the last day to act is Jan. 7
   * (`seasonGuaranteedFrom`). */
  guaranteeDate: string;
  /** Jan. 15: over-the-cap Bird re-signs above 120% become tradeable (§8(d)(iii)). */
  jan15: string;
  /** Aug. 31: the last day a stretch can spread this season's salary. From
   * Sept. 1 only the seasons after it are spread (Art. VII §7(d)(6)(i)). */
  stretchDeadline: string;
  /** The trade deadline (3 p.m. ET). The last day a trade can be made. */
  tradeDeadline: string;
  /** Mar. 1: a player waived after it is not playoff-eligible with a new team. */
  playoffWaiverDeadline: string;
}

/**
 * Where a date falls in the league year. One phase at a time, in this order,
 * each ending the day before the next begins:
 *
 *   offseason          league year opens → the day before camp
 *   camp               camp opens → the day before opening night
 *   pre_dec15          opening night → Dec. 14
 *   dec15_to_deadline  Dec. 15 → the trade deadline, inclusive
 *   post_deadline      the day after the deadline → the last day of the season
 *   postseason         the day after the season → June 30 (the §2(e)(2)(ii) window)
 */
export type LeaguePhase =
  | "offseason"
  | "camp"
  | "pre_dec15"
  | "dec15_to_deadline"
  | "post_deadline"
  | "postseason";

/** The four buckets Art. VII §6(j)(4)(ii) cares about (see `Trade.timing`). */
export type TradeTiming = "offseason" | "pre_dec15" | "dec15_to_deadline" | "post_deadline";

/* ----------------------------- Trades ----------------------------- */

export interface PlayerMovement {
  playerId: string;
  /** Team tricode the player is leaving. */
  from: string;
  /** Team tricode the player is joining. */
  to: string;
}

export interface CashMovement {
  from: string;
  to: string;
  amount: number;
}

export interface ApronTeamSalaryAdjustments {
  /** Art. VII §2(e)(1)(iii): amounts addable to Team Salary under §4(a)(1)(iii). */
  section4a1iiiAmounts?: number;
  /** Art. VII §2(e)(1)(iv): Free Agent Amounts excluded from Apron Team Salary. */
  freeAgentAmounts?: number;
  /** Art. VII §2(e)(1)(v): RFA qualifying/first-refusal amounts added back. */
  restrictedFreeAgentTenderAmounts?: number;
  /** Art. VII §2(e)(1)(vi): unsigned first-round-pick amounts excluded. */
  unsignedFirstRoundPickAmounts?: number;
  /** Art. VII §2(e)(1)(vii): outstanding required tenders to first-round picks. */
  requiredTenderAmounts?: number;
  /** Art. VII §2(e)(1)(viii): exception amounts deemed included in Team Salary. */
  exceptionAmountsDeemedIncluded?: number;
  /** Art. VII §2(e)(1)(ix): amounts excluded from Team Salary under §4(l). */
  section4lExcludedAmounts?: number;
  /** Art. VII §2(e)(1)(x): incomplete-roster charges are excluded from Apron Team Salary. */
  incompleteRosterCharges?: number;
}

/** A traded-player exception a team uses in a trade. */
export interface TpeUse {
  /** Incoming salary it absorbs. */
  amount: number;
  /** Standing before this trade's session. */
  preExisting: boolean;
  /** Restriction-table row F: unusable over the first apron, and using it
   * hard-caps the team there. */
  firstApronCap?: boolean;
  /** Restriction-table row J: it arose when the team sent out a player in a
   * sign-and-trade, so it is unusable over the second apron, and using it
   * hard-caps the team there. */
  signAndTrade?: boolean;
  label?: string;
}

export interface Trade {
  /** All teams party to the trade. */
  teams: string[];
  players: PlayerMovement[];
  cash?: CashMovement[];
  /** Un-renounced free-agent cap holds per team. Holds count toward Team
   * Salary (Art. VII §4(d)), so they consume below-cap absorption room —
   * but NOT apron status, which `teamSalary` (signed salary) already
   * reflects. Omitted = no holds (legacy behavior). */
  capHolds?: Record<string, number>;
  /** Traded-player-exception usage per team: `amount` of incoming salary
   * absorbed into a standing TPE (needs no matching, §6(j)(1)(i)).
   * `preExisting` TPEs (minted before this offseason) still lose to §6(n)(2)
   * room renunciation, but the restriction-table row F apron gate keys off
   * `firstApronCap`, NOT `preExisting`: only a TPE that AROSE during a prior
   * Regular Season (or a prior offseason whose following Regular Season has
   * ended) is row-F restricted — unusable if post-trade apron salary would
   * exceed the first apron, and using one hard-caps the team there for the
   * year (§6(j)(1)(i)). A TPE that AROSE in the CURRENT offseason carries no
   * such gate until after the following Regular Season, so `firstApronCap` is
   * false for it even though `preExisting` is true. When `firstApronCap` is
   * omitted the engine falls back to `preExisting` (legacy callers). The app
   * layer owns the TPE ledger (amounts, expiry, §6(n)(2) room-team
   * renunciation) and sets both flags; the engine enforces the apron
   * consequences and carves the absorbed salary out of matching. */
  tpeUse?: Record<string, TpeUse>;
  /** A signing exception a team uses to take contracts by assignment (Art. VII
   * §6(d)(1), §6(e)(1), §6(g)(1)): the named incoming players need no
   * matching. The app owns the ledger and says how much of the exception the
   * team has `available` on the day; the engine holds the use to that amount,
   * to the remaining-term limit, and to the first apron where the exception
   * carries one (restriction-table rows A and B). */
  exceptionUse?: Record<string, ExceptionUse>;
  /**
   * Timing bucket for the Art. VII §6(j)(4)(ii) minimum-player aggregation
   * restriction. Omitted, it is read off `date` and the year's calendar
   * (`tradeTimingOn`); with neither, offseason, when the restriction applies.
   */
  timing?: TradeTiming;
  /** The day the trade is made, ISO yyyy-mm-dd. Between the day after the
   * last day of the Regular Season and June 30 (per `LeagueConstants.calendar`)
   * a row E–J trade is also tested against, and hard-caps the team through,
   * the Subsequent Salary Cap Year (Art. VII §2(e)(2)(ii)). Omitted = no
   * date-gated rules. */
  date?: string;
  /** Match each side as one sum and look no further. For a caller choosing
   * between ways to make a trade work, never for a ruling. */
  oneSum?: boolean;
}

/** The signing exceptions that can also take a contract in a trade. The
 * taxpayer mid-level cannot: Art. VII §6(f)(1) says "sign" and nothing more. */
export type AssignmentException = "ntmle" | "room_mle" | "bae";

export interface ExceptionUse {
  exception: AssignmentException;
  /** The incoming players taken into it. Whole contracts: Art. VII §6(m)
   * forbids combining exceptions to fit one player. */
  playerIds: string[];
  /** Dollars of the exception the team has left on the day of the trade. */
  available: number;
}

/* ----------------------------- Verdicts ----------------------------- */

export interface RuleResult {
  ruleId: string;
  ok: boolean;
  teamId?: string;
  /** Plain-English explanation, e.g. "Suns are over the second apron and cannot aggregate salaries." */
  reason: string;
  /** CBA reference / source for the rule. */
  citation: string;
}

export interface TeamTradeSummary {
  teamId: string;
  preTradeSalary: number;
  postTradeSalary: number;
  preTradeTier: ApronTier;
  postTradeTier: ApronTier;
  outgoingSalary: number;
  incomingSalary: number;
  /** Actual cap/apron salary leaving and arriving; may differ from matching values for BYC/poison-pill. */
  outgoingCapSalary: number;
  incomingCapSalary: number;
  maxIncomingAllowed: number;
  matchingRule: string;
  /** Incoming salary absorbed into a traded-player exception (no matching). */
  tpeAbsorbed?: number;
  /** Incoming salary taken into a signing exception by assignment (no
   * matching), and which exception. */
  exceptionAbsorbed?: number;
  exceptionUsed?: AssignmentException;
  /** The team used its taxpayer mid-level, so it was held to 100% plus
   * $250,000 and can't use the expanded exception (§2(e)(2)(iii)(B)). */
  noExpanded?: true;
  /** Players sent out who counted for less than their salary, because some of
   * it isn't guaranteed yet (§6(j)(6)). `outgoingSalary` is less than the
   * salaries on the sheet add up to by the difference. `fullFrom` is the day
   * all of it would count; absent after the season, when waiting changes
   * nothing. */
  notGuaranteed?: { name: string; salary: number; counts: number; fullFrom?: string }[];
  /** Set when the side only works as several exceptions used together (Art.
   * VII §6(j)(1)): who was matched against whom, and each part's limit. Then
   * `maxIncomingAllowed` is the parts' limits added up. */
  pieces?: MatchedPiece[];
}

/** One part of a team's side, matched on its own. */
export interface MatchedPiece {
  /** playerIds the team sent, and took back for them. */
  out: string[];
  in: string[];
  /** The same, by name: "Kris Dunn" for "Zeke Nnaji". */
  outNames: string[];
  inNames: string[];
  outgoingSalary: number;
  incomingSalary: number;
  maxIncoming: number;
  matchingRule: string;
}

/** A hard cap a trade triggers (Art. VII §2(e)(2), Transaction Restrictions
 * Table rows E–J). */
export interface TradeHardCap {
  teamId: string;
  /** Restriction-table row: A bi-annual exception, B non-taxpayer mid-level,
   * E expanded TPE, F standing standard TPE, H aggregated standard TPE,
   * I cash paid. (G and J are not modeled; C and D are raised by the app's
   * sign-and-trade and signing paths.) */
  row: "A" | "B" | "E" | "F" | "H" | "I" | "J";
  level: "first_apron" | "second_apron";
  /** Every Salary Cap Year the cap binds in: the trade's own year, plus the
   * Subsequent Salary Cap Year for a trade made after the Regular Season. */
  leagueYears: string[];
  citation: string;
}

export interface TradeVerdict {
  legal: boolean;
  /** Hard caps the trade triggers, whether or not it is legal. */
  hardCaps: TradeHardCap[];
  teams: TeamTradeSummary[];
  /** Only the failed checks. */
  violations: RuleResult[];
  /** Every check run (passed and failed) — useful for an audit/explain panel. */
  checks: RuleResult[];
}
