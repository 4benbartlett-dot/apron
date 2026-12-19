export interface ScheduleRow { date: string; away: string; home: string; awayPts?: number; homePts?: number; remarks?: string }
export type Game = Omit<ScheduleRow, "remarks">;
/** `problems` is empty when one Cup final at most was set aside and every team is left with 82 games. */
export function regularSeasonGames(rows: ScheduleRow[]): { games: Game[]; dropped: ScheduleRow[]; problems: string[] };
export function recordsOf(games: Game[]): Record<string, { w: number; l: number }>;
