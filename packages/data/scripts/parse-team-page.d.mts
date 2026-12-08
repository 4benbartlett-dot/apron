export interface TeamPageRow { name: string; pos: string; type: string; cap: number; base: number; likely: number; unlikely: number; tradeBonus: number; guaranteed: number; nonGuaranteed: boolean }
export interface TeamPage {
  detail: "full" | "caps";
  active: TeamPageRow[];
  twoWay: TeamPageRow[];
  /** Rows in the roster's shape that are not on it ("Pending Transactions"). Not counted. */
  pending: TeamPageRow[];
  dead: { name: string; flag: string; cap: number }[];
  holds: { name: string; pos: string; type: string; cap: number; qo: number; rights: string }[];
  exceptions: { type: string; reason: string; usedOn: string; expires: string; original: number; available: number }[];
  summary: { hardCap: string | null; activeRoster?: number; deadMoney?: number; capHold?: number; capTotal?: number; apronTotal?: number };
  /** Why the page should not be trusted. Empty when the rows add up to the page's own totals. */
  problems: string[];
}
export function parseTeamPage(html: string): TeamPage;
export function reconcile(page: Omit<TeamPage, "problems">): string[];
