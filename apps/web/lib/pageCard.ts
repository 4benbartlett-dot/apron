/**
 * The picture a page shows when its link is posted. Until Dec 30, 2026 the
 * articles, the terms and all sixty team pages named no image of their own:
 * a page that sets `openGraph` replaces the site's, picture and all, so 81 of
 * 95 pages unfurled without one on anything that reads og:image.
 *
 * `/api/og?page=blog/<slug>` draws it. The page is looked up here, so the
 * card says what the page says and an address can't put words on it.
 */
import { DATA_AS_OF } from "@apron/data";
import { apronTeamSalary } from "@apron/cba-engine";
import { BASE_CONTRACTS, C, feedStateOf, hardCapOrdinal, leagueData, TEAM_IDS, teamMeta } from "@/lib/league";
import { postBySlug } from "@/lib/blog";
import { fmtM } from "@/lib/format";
import { teamIdFromSlug, termBySlug } from "@/lib/seo";

export interface PageCard {
  kicker: string;
  title: string;
  line: string;
  /** A team's apron salary, drawn against the four lines. */
  payroll?: number;
}

export type CardPage = `blog/${string}` | `terms/${string}` | `team/${string}` | `machine/${string}`;

function teamCard(id: string, kicker: string): PageCard {
  const payroll = apronTeamSalary(leagueData(BASE_CONTRACTS), id, C);
  const room = C.firstApron - payroll;
  const cap = feedStateOf(id).hardCap;
  const capped = Number.isFinite(cap) ? ` Hard-capped at the ${hardCapOrdinal(cap)} apron.` : "";
  return {
    kicker,
    title: teamMeta(id).name,
    line: `${fmtM(payroll)} in apron salary, ${fmtM(Math.abs(room))} ${room >= 0 ? "under" : "over"} the first apron.${capped}`,
    payroll,
  };
}

export function pageCard(page: string): PageCard | null {
  const [kind, key = ""] = page.split("/");
  if (kind === "blog") {
    const p = postBySlug(key);
    return p ? { kicker: "THE BLOG", title: p.title, line: p.dek } : null;
  }
  if (kind === "terms") {
    const t = termBySlug(key);
    return t ? { kicker: "THE GLOSSARY", title: t.question, line: t.metaDescription } : null;
  }
  if (kind === "team") return TEAM_IDS.includes(key) ? teamCard(key, "CAP SHEET") : null;
  if (kind === "machine") {
    const id = teamIdFromSlug(key);
    return id ? teamCard(id, "TRADE MACHINE") : null;
  }
  return null;
}

/** For a page's `openGraph.images` and `twitter.images`. The date in the
 * address makes a site that keeps pictures fetch it again after a refresh. */
export function cardImage(page: CardPage, alt: string): { url: string; width: number; height: number; alt: string } {
  return { url: `/api/og?page=${page}&v=${DATA_AS_OF}`, width: 1200, height: 630, alt };
}
