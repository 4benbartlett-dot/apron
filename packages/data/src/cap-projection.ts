/**
 * Next season's salary cap and tax line as the league last projected them to
 * its teams. A projection is a reported fact with a date, and the league
 * replaces it: when a new one is reported, replace these figures and the
 * source. The real cap is set at the end of June, and this file goes then.
 */
export const CAP_PROJECTION = {
  leagueYear: "2027-28",
  salaryCap: 176_000_000,
  luxuryTaxLine: 213_000_000,
  reported: "2026-09-12",
  /** The projection before this one, and when teams were given it. */
  previous: { salaryCap: 174_000_000, secondApron: 234_000_000, reported: "2026-06-30" },
  source:
    "Fred Katz, The Athletic (Sep 12, 2026): $176 million cap, $213 million tax line. Before it, Mike Vorkunov, The Athletic (Jun 30, 2026): $174 million cap, $234 million second apron.",
} as const;

/**
 * Where a line set by the cap lands at a given cap. Art. VII §2(a)(4)(iii):
 * each apron is its 2023-24 level times the cap over the 2023-24 cap, so from
 * one season to the next an apron moves by the same fraction the cap does.
 */
export const scaledToCap = (line: number, cap: number, nextCap: number): number => Math.round((line * nextCap) / cap);
