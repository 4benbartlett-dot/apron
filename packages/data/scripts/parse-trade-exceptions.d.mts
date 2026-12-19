export interface SpotracException { team: string; player: string; expires: string; original: number; amount: number }
/** `problems` is empty when the table was found and every row in it was read. */
export function parseSpotracExceptions(html: string): { rows: SpotracException[]; problems: string[] };
