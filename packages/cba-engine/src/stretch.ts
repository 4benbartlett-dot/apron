import type { LeagueCalendar, LeagueConstants } from "./types";

export interface StretchResult {
  /** Number of seasons the remaining dead money is spread over. */
  years: number;
  /** Annual dead-money cap hit after stretching. */
  perYear: number;
  /**
   * False if this contract's stretched per-year hit alone would exceed 15% of
   * the cap. (The CBA's guardrail is on the team's TOTAL stretched salary in a
   * year, so this is a necessary — not fully sufficient — check.)
   */
  legal: boolean;
}

/**
 * Stretch provision (2023 CBA Art. VII §7, printed p. 258): a waived player's
 * remaining guaranteed salary may be spread over twice the number of remaining
 * seasons plus one. A team may not stretch if the resulting dead money in any
 * future year would exceed 15% of that year's Salary Cap.
 */
export function stretchProvision(
  remainingSalary: number,
  remainingSeasons: number,
  c: LeagueConstants,
): StretchResult {
  const years = Math.max(1, 2 * Math.max(0, remainingSeasons) + 1);
  const perYear = remainingSalary / years;
  return { years, perYear, legal: perYear <= c.salaryCap * 0.15 };
}

export interface Stretch extends StretchResult {
  /** The first season of the spread. */
  from: string;
  /** The seasons counted: twice these, plus one, is `years`. */
  seasons: number;
  /** The salary that is spread. */
  amount: number;
}

/**
 * The stretch of a waived player's salary, elected on `date` (Art. VII
 * §7(d)(6)(i)). Through Aug. 31 it takes in this season. From Sept. 1 this
 * season's salary "shall remain unchanged", and only the seasons after it are
 * spread, over twice their number plus one, starting next season. Null when
 * nothing is left to spread, as with a contract in its last season.
 *
 * `owed` is what each season still owes him; `seasonsLeft` counts the seasons
 * left from this one on, a player option among them and a team option not.
 * It isn't allowed if the team's waived players, `otherWaived` included, would
 * take more than 15% of this season's cap in any future season (§7(d)(6)(iii)).
 */
export function stretchOn(
  date: string,
  owed: { leagueYear: string; salary: number }[],
  seasonsLeft: number,
  cal: LeagueCalendar,
  c: LeagueConstants,
  otherWaived: Record<string, number> = {},
): Stretch | null {
  const wholeContract = date <= cal.stretchDeadline;
  const seasons = seasonsLeft - (wholeContract ? 0 : 1);
  const amount = owed.reduce((s, y) => s + (wholeContract || y.leagueYear > cal.leagueYear ? y.salary : 0), 0);
  if (seasons < 1 || amount <= 0) return null;
  const { years, perYear } = stretchProvision(amount, seasons, c);
  const start = Number(cal.leagueYear.slice(0, 4)) + (wholeContract ? 0 : 1);
  const spread = new Set(Array.from({ length: years }, (_, k) => seasonFrom(start + k)));
  const legal = [...new Set([...spread, ...Object.keys(otherWaived)])]
    .filter((y) => y > cal.leagueYear)
    .every((y) => (otherWaived[y] ?? 0) + (spread.has(y) ? perYear : 0) <= c.salaryCap * 0.15);
  return { from: seasonFrom(start), seasons, amount, years, perYear, legal };
}

/** 2027 → "2027-28". */
export const seasonFrom = (year: number) => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
