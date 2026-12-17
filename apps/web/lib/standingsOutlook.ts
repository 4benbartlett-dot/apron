import { BASE_CONTRACTS, TEAM_IDS, seasonOutlook, teamMeta } from "@/lib/league";
import type { TeamOutlook } from "@/lib/seasonSim";

export const STANDINGS_SIMS = 5000;

let _outlook: Record<string, TeamOutlook> | null = null;

/** The season simulated on the league as it stands. Run once, when the site is
 * built, for the standings page and its description. */
export const leagueOutlook = (): Record<string, TeamOutlook> =>
  (_outlook ??= seasonOutlook(BASE_CONTRACTS, STANDINGS_SIMS));

/** The team projected to win the most games in a conference. */
export const projectedFirst = (conference: "East" | "West"): string => {
  const o = leagueOutlook();
  return TEAM_IDS.filter((t) => teamMeta(t).conference === conference).sort(
    (a, b) => o[b]!.wins - o[a]!.wins || o[b]!.playoffs - o[a]!.playoffs,
  )[0]!;
};
