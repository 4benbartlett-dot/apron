import { nextLeagueYear } from "@apron/cba-engine";

/**
 * Who used the bi-annual exception, and in which season.
 *
 * Art. VII §6(d)(3): a team "may not use all or any portion of the Bi-annual
 * Exception … in any two (2) consecutive Salary Cap Years". Any portion: a
 * team that spent a dollar of it in one season has none the next. So what a
 * team has this season turns on last season's book, which this season's feed
 * does not carry.
 *
 * Each use is a reported fact, listed with the player and where it was
 * reported. Add this season's as they happen, and the bar rolls forward with
 * the league year: `biAnnual.test.ts` fails if a team the feed says has spent
 * some of its 2026-27 exception is missing here.
 */
export interface BiAnnualUse {
  team: string;
  leagueYear: string;
  player: string;
  /** Signed with it, or took his contract by trade. */
  how: "signing" | "trade";
  source: string;
}

const GLOSSARY =
  "Hoops Rumors, “Hoops Rumors Glossary: Bi-Annual Exception” (Mar 2026); Luke Adams, “How Teams Are Using 2026/27 Bi-Annual Exceptions” (Jul 17, 2026)";
const TRACKER = "Luke Adams, Hoops Rumors, “How Teams Are Using 2026/27 Bi-Annual Exceptions” (Jul 17, 2026); Spotrac's team pages";

export const BI_ANNUAL_USES: BiAnnualUse[] = [
  { team: "CHA", leagueYear: "2025-26", player: "Malaki Branham", how: "trade", source: GLOSSARY },
  { team: "DET", leagueYear: "2025-26", player: "Daniss Jenkins", how: "signing", source: GLOSSARY },
  { team: "LAL", leagueYear: "2025-26", player: "Marcus Smart", how: "signing", source: GLOSSARY },
  { team: "UTA", leagueYear: "2025-26", player: "Kevin Love", how: "trade", source: GLOSSARY },
  { team: "WAS", leagueYear: "2025-26", player: "Blake Wesley", how: "trade", source: GLOSSARY },
  { team: "DAL", leagueYear: "2026-27", player: "Marcus Sasser", how: "trade", source: TRACKER },
  { team: "PHI", leagueYear: "2026-27", player: "Ariel Hukporti", how: "signing", source: TRACKER },
  { team: "SAC", leagueYear: "2026-27", player: "Precious Achiuwa", how: "signing", source: TRACKER },
];

/** The use that bars `team` from the bi-annual in `leagueYear`: its use in the
 * season before. Undefined when nothing does. */
export function biAnnualBarFor(team: string, leagueYear: string): BiAnnualUse | undefined {
  return BI_ANNUAL_USES.find((u) => u.team === team && nextLeagueYear(u.leagueYear) === leagueYear);
}
