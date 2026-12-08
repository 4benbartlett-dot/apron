export interface ParsedTransaction {
  player: string;
  pos: string;
  date: string;
  type: string;
  detail: string;
}
export function classify(detail: string): string;
/** `problems` is empty when every row of the page's table came out as a transaction. */
export function parseTransactions(html: string): { rows: ParsedTransaction[]; problems: string[]; tableFound: boolean };
