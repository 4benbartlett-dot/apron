import type { Contract, ContractYear, LeagueCalendar, LeagueConstants } from "./types";
import { isLeagueCalendar, isRegularSeason, postSeasonWindow, regularSeasonDays, seasonDaysLeft } from "./constants/calendar";
import { tradeSalaryForYear } from "./derive";

/** A waived player is on waivers for two days, and is paid for them. */
export const WAIVER_DAYS = 2;

/**
 * The first day this season is owed in full to anyone still under contract:
 * January 8. A contract terminated from January 10 on pays the whole season
 * (Uniform Player Contract ¶16(a)(iii)(B)), and one is terminated when the
 * player clears waivers, so January 7 is the last day to waive him for less.
 * For trades the agreement writes the day out: "the period from January 8
 * through the last day of the Regular Season" (Art. VII §6(j)(6)(i)).
 */
export function seasonGuaranteedFrom(cal: LeagueCalendar): string {
  const d = new Date(`${cal.guaranteeDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - WAIVER_DAYS);
  return d.toISOString().slice(0, 10);
}

/** The first day this season is all his if he is still under contract: the day
 * it is for everyone, or his contract's own if that is sooner. */
export function fullyGuaranteedFrom(y: ContractYear, cal: LeagueCalendar): string {
  const everyone = seasonGuaranteedFrom(cal);
  return y.fullOn && y.fullOn < everyone ? y.fullOn : everyone;
}

/** Days of this season's salary he has been paid for through `date`, plus
 * `ahead` more, out of the days the contract covers. */
export function daysEarned(contract: Contract, date: string, cal: LeagueCalendar, ahead = 0): { days: number; of: number } {
  const of = contract.paidDays ?? regularSeasonDays(cal);
  if (!isRegularSeason(date, cal)) return { days: date > cal.regularSeasonEnd ? of : 0, of };
  return { days: Math.max(0, Math.min(of, of - seasonDaysLeft(date, cal) + 1 + ahead)), of };
}

/**
 * How much of one season is the player's on `date`, whatever happens to the
 * contract next: all of it once it is guaranteed; until then the guaranteed
 * part or, for the season being played, what he has been paid if that is
 * more. `ahead` counts days still to be paid (two, for a player waived today).
 *
 * A team option nobody has picked up is owed nothing (Art. II §4(h)). A
 * player option is owed like any season (Art. XII §2(a)(A)).
 */
export function securedSalary(contract: Contract, y: ContractYear, date: string, cal: LeagueCalendar, ahead = 0): number {
  if (y.guarantee === "team_option") return 0;
  const floor = y.guaranteed ?? (y.guarantee === "non_guaranteed" ? 0 : y.salary);
  if (floor >= y.salary || (y.fullOn && date >= y.fullOn)) return y.salary;
  if (y.leagueYear !== cal.leagueYear) return floor;
  if (date >= seasonGuaranteedFrom(cal)) return y.salary;
  const { days, of } = daysEarned(contract, date, cal, ahead);
  return Math.min(y.salary, Math.max(floor, Math.round(((y.pays ?? y.salary) / of) * days)));
}

/**
 * What a player counts for the team sending him, for matching salaries. His
 * Salary is "reduced by the amount of the player's unearned Base Compensation
 * that, at the time of the trade, is not fully protected" (Art. VII
 * §6(j)(6)). The agreement's own example is an $8 million salary with $1
 * million protected: $1 million before opening night, $2 million a quarter of
 * the way through the season, $8 million on January 8.
 *
 * From the day after the Regular Season he counts at the lesser of this
 * season's salary and next season's, less whatever of next season's isn't
 * protected (§6(j)(6)(iii)).
 *
 * The team acquiring him counts all of it. With no date there is nothing to
 * measure, and the full salary stands.
 */
export function outgoingTradeSalary(contract: Contract, c: LeagueConstants, date: string | undefined): number {
  const full = tradeSalaryForYear(contract, c.leagueYear);
  const cal = c.calendar;
  if (!date || !isLeagueCalendar(cal) || date < cal.leagueYearOpens) return full;
  const after = postSeasonWindow(date, c);
  const y = contract.years.find((x) => x.leagueYear === (after?.subsequentYear ?? c.leagueYear));
  // An expiring contract, or one whose next season is an undecided option.
  if (!y || y.tradeSalary != null || (after && y.guarantee.endsWith("_option"))) return full;
  return Math.min(full, securedSalary(contract, y, date, cal));
}
