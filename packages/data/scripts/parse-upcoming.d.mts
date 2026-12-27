export interface UpcomingRow { date: string; player: string; team: string; kind: string; season: string; amount: number; note: string }
/** "Jan 6Wed" as printed, and the day the page was pulled → "1/6/2027"; null when no year fits. */
export function datedOn(cell: string, pulled: string): string | null;
/** `problems` is empty when every row of every month's table was read. */
export function parseUpcoming(html: string, pulled: string): { rows: UpcomingRow[]; problems: string[] };
