import type { Contract, ContractYear, LeagueCalendar, LeagueConstants } from "./types";
import { veteranExtensionOpenOn } from "./constants/calendar";
import { seasonFrom } from "./stretch";
import { playerMaxSalary } from "./maxsalary";

/**
 * Maximum first-year salary of a standard VETERAN EXTENSION (2023 CBA Art. VII
 * §7(a), printed p. 251): the GREATER of 140% of the final-year Regular Salary
 * of the original contract or 140% of the estimated average salary, capped at
 * the player's maximum. Subsequent years may move ±8% of the first new year.
 */
export function veteranExtensionMax(
  priorFinalSalary: number,
  yearsOfService: number,
  c: LeagueConstants,
): number {
  const ceiling = Math.max(priorFinalSalary * 1.4, c.estimatedAverageSalary * 1.4);
  return Math.min(playerMaxSalary(yearsOfService, priorFinalSalary, c), ceiling);
}

/**
 * Maximum first-year salary of an EXTEND-AND-TRADE (2023 CBA Art. VII §8(e)(2),
 * printed p. 252): the GREATER of 120% of the final-year salary or 120% of the
 * estimated average salary, capped at the max. Extend-and-trades also limit
 * added term and use 5% raises.
 */
export function extendAndTradeMax(
  priorFinalSalary: number,
  yearsOfService: number,
  c: LeagueConstants,
): number {
  const ceiling = Math.max(priorFinalSalary * 1.2, c.estimatedAverageSalary * 1.2);
  return Math.min(playerMaxSalary(yearsOfService, priorFinalSalary, c), ceiling);
}

/**
 * Maximum first-year salary after a RENEGOTIATION (2023 CBA Art. VII §7(c),
 * printed p. 255). ONLY a team with Room under the cap may renegotiate, and the
 * raise is limited to the team's Room; the renegotiated salary is still capped
 * at the player's maximum. Returns the current salary unchanged when the team
 * has no Room (renegotiation is not permitted).
 */
export function renegotiationMax(
  committedTeamSalary: number,
  currentSalary: number,
  yearsOfService: number,
  c: LeagueConstants,
): number {
  const room = c.salaryCap - committedTeamSalary;
  if (room <= 0) return currentSalary; // no Room → cannot renegotiate
  return Math.min(
    playerMaxSalary(yearsOfService, currentSalary, c),
    currentSalary + room,
  );
}

/** One way to extend a contract: where the new seasons start, and what the
 * agreement measures them against. */
export interface ExtensionRoute {
  /** The option turned down as part of the extension, when there is one. */
  overOption?: ContractYear;
  /** The first new season. */
  start: string;
  /** The salary in the last season the contract keeps. The 140% ceiling and
   * the 120% extend-and-trade limit are both measured from it. */
  finalSalary: number;
  /** Seasons the contract keeps, from this one on. */
  seasonsLeft: number;
  minYears: number;
  maxYears: number;
  /** Whether it can be signed on the date asked about (Art. VII §7(a)(1)). */
  open: boolean;
}

/**
 * The ways a veteran's contract can be extended on `date`. Every contract can
 * be extended from its end. One that ends in an option can also be extended
 * from the option season, with the option turned down as part of the deal, if
 * the new term covers at least two seasons (Art. VII §7(a)(2)(iii)). During
 * the season that is often the only way: an extension signed then has to
 * start next season. The contract and its extension cover five seasons at
 * most, this one included, and four of them new.
 */
export function extensionRoutes(c: Contract, date: string, cal: LeagueCalendar): ExtensionRoute[] {
  const left = c.years
    .filter((y) => y.leagueYear >= cal.leagueYear)
    .sort((a, b) => a.leagueYear.localeCompare(b.leagueYear));
  const route = (kept: ContractYear[], overOption?: ContractYear): ExtensionRoute => {
    const start = seasonFrom(Number((kept.at(-1)?.leagueYear ?? cal.leagueYear).slice(0, 4)) + 1);
    const minYears = overOption ? 2 : 1;
    return {
      overOption,
      start,
      finalSalary: kept.at(-1)?.salary ?? 0,
      seasonsLeft: kept.length,
      minYears,
      maxYears: Math.max(minYears, Math.min(4, 5 - kept.length)),
      open: veteranExtensionOpenOn(date, start, cal).open,
    };
  };
  const isOption = (y?: ContractYear) => !!y && /_option$/.test(y.guarantee);
  const last = left.at(-1);
  // A rookie scale contract ends in two options, and is extended by its own rules.
  const over = left.length > 1 && isOption(last) && !isOption(left.at(-2));
  return [route(left), ...(over ? [route(left.slice(0, -1), last)] : [])];
}
