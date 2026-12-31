import type { Contract, ContractYear, LeagueConstants } from "./types";
import { isLeagueCalendar, regularSeasonDays, seasonDaysLeft } from "./constants/calendar";
import { seasonGuaranteedFrom } from "./guarantees";
import { playerMaxSalary } from "./maxsalary";

/** A trade bonus on the day of the trade that pays it. */
export interface TradeBonus {
  /** All of it, in dollars. */
  total: number;
  /** The part that lands on this season's salary. */
  thisSeason: number;
  /** What each season takes, this one included. */
  seasons: Record<string, number>;
  /** His maximum salary cut it (Art. II §7(f)). */
  capped: boolean;
}

const isOption = (y: ContractYear) => /option$/.test(y.guarantee);
/** Base Compensation: salary without its performance bonuses. */
const base = (y: ContractYear) => (y.pays ?? y.salary) - (y.likelyBonus ?? 0);

/**
 * What a trade on `date` pays a player whose contract has a trade bonus.
 *
 *  - It is a share of "the Base Compensation remaining to be earned under the
 *    Contract at the time of the trade (excluding an Option Year if not yet
 *    exercised)" (Art. XXIV §2(a)(iii)(A)), so it shrinks every day of the
 *    season. The day of the trade is still to be earned.
 *  - It is spread over this season and the ones after it "in proportion to
 *    the percentage of Base Compensation in each such Salary Cap Year that, at
 *    the time of allocation, is protected for lack of skill" (Art. VII
 *    §3(b)(2)): evenly, when they are all guaranteed.
 *  - It is cut to what fits under his maximum this season, unlikely bonuses
 *    counted (Art. II §7(f)), which for a player at the maximum is nothing.
 *
 * Aaron Gordon's 3%, traded on Dec 16, 2026 with 117 of 174 days and one
 * guaranteed season left: $840,581 a season, which is what was filed. An
 * undated trade is one before the season, with all of it still to be earned.
 */
export function tradeBonusOn(contract: Contract, c: LeagueConstants, date?: string): TradeBonus | null {
  const now = contract.years.find((y) => y.leagueYear === c.leagueYear);
  if (!contract.tradeKickerPct || !now || contract.deadMoney) return null;
  const cal = isLeagueCalendar(c.calendar) ? c.calendar : undefined;
  const years = contract.years.filter((y) => y.leagueYear >= c.leagueYear && (y === now || !isOption(y)));

  let left = 1;
  if (cal && date) {
    const of = contract.paidDays ?? regularSeasonDays(cal);
    left = Math.min(1, seasonDaysLeft(date, cal) / of);
  }
  const remaining = years.reduce((s, y) => s + base(y) * (y === now ? left : 1), 0);
  let total = Math.min(remaining * contract.tradeKickerPct, contract.tradeKickerMax ?? Infinity);

  const settled = !!cal && !!date && date >= seasonGuaranteedFrom(cal);
  const share = (y: ContractYear) => {
    if (y === now && settled) return 1;
    const sure = y.guaranteed ?? (y.guarantee === "non_guaranteed" ? 0 : y.salary);
    return y.salary > 0 ? Math.min(1, sure / y.salary) : 0;
  };
  const weights = years.map(share);
  // Nothing protected: all of it is this season's.
  if (!weights.some((w) => w > 0)) weights[years.indexOf(now)] = 1;
  const sum = weights.reduce((s, w) => s + w, 0);
  const mine = weights[years.indexOf(now)]!;

  const prior = contract.years.filter((y) => y.leagueYear < c.leagueYear).at(-1)?.salary ?? 0;
  const most = Math.max(
    playerMaxSalary(contract.yearsOfService ?? 10, prior, c),
    (contract.maxSalaryPct ?? 0) * c.salaryCap,
  );
  const room = Math.max(0, most - now.salary - (now.excludedPerformanceBonus ?? 0));
  const capped = (total * mine) / sum > room;
  if (capped) total = (room * sum) / mine;
  const seasons = Object.fromEntries(years.map((y, i) => [y.leagueYear, Math.round((total * weights[i]!) / sum)]));
  return { total: Math.round(total), thisSeason: seasons[c.leagueYear]!, seasons, capped };
}

/** The bonus a trade adds to this season's salary. A replay of a trade that
 * happened knows it to the dollar (`tradeBonusPaid`). */
export const tradeBonusThisSeason = (contract: Contract, c: LeagueConstants, date?: string): number =>
  contract.tradeBonusPaid ?? tradeBonusOn(contract, c, date)?.thisSeason ?? 0;
