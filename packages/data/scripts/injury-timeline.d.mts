export interface InjuryCalibration {
  /** Days more once a stated date is this close or has passed. */
  statedFloor: number;
  /** Days more when there is no timeline, by days out so far (up to `to`). */
  noTimeline: { to: number; more: number }[];
}
export interface FiledReturn { back: Date | number; filed: Date }
export function isOut(desc: string): boolean;
/** Days from the report, Infinity for the season, or null when it gives no timeline. */
export function statedDays(desc: string, reported: Date): number | null;
/** The day the sentence was said, when it prints one; else the day it was updated. */
export function saidOn(desc: string, updated: Date): Date;
export function recoveryMonths(desc: string): number;
export function injuryType(desc: string): string;
export function typicalMore(cal: InjuryCalibration, sofar: number): number;
export function daysLeft(x: { desc: string; updated: Date; since?: Date; today: Date; cal: InjuryCalibration; filed?: FiledReturn; until?: Date }): { days: number; basis: string; until?: Date };
