export interface ReportRow { date: string; team: string; name: string; status: string; reason: string }
export interface ReportGame { date: string; away: string; home: string }
export function parseInjuryReport(html: string): { rows: ReportRow[]; games: ReportGame[]; unfiled: { date: string; team: string }[] };
/** One spelling for a name, from "Last, First" or "First Last". */
export function nameKey(name: string): string;
export function isInjury(reason: string): boolean;
export function injuryIn(reason: string): string;
/** A tear, a break, or an operation. */
export function isMajor(reason: string): boolean;
export function absences(reports: { day: string; rows: ReportRow[]; games: ReportGame[] }[]): Record<string, { name: string; games: { day: string; team: string; status: string | null; reason: string; out: boolean }[] }>;
