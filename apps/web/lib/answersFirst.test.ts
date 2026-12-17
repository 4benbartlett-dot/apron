import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CAP_PROJECTION, scaledToCap } from "@apron/data";
import { BASE_CONTRACTS, C, TEAM_IDS, seasonOutlook, teamNickname } from "@/lib/league";
import { SEO_TERMS, minimumScale, teamLines, termBySlug } from "@/lib/seo";
import { postBySlug } from "@/lib/blog";
import { fmtFull, fmtM } from "@/lib/format";
import { STANDINGS_SIMS, leagueOutlook, projectedFirst } from "@/lib/standingsOutlook";
import { StandingsBoard } from "@/components/StandingsBoard";

// Bing Webmaster Tools, Dec 16, 2026: /standings was shown 247 times and
// clicked 4, and the page it was sent said "Simulating the season…" where the
// table goes. /terms/minimum-contract was shown 198 times and clicked 0: its
// description began "Selected rows from", and the scale left out four steps.
describe("the standings page arrives with its numbers", () => {
  // The test runner compiles JSX to React.createElement and expects the global.
  (globalThis as { React?: typeof React }).React = React;
  const html = renderToStaticMarkup(React.createElement(StandingsBoard, { outlook: leagueOutlook(), sims: STANDINGS_SIMS }));

  it("all thirty teams, with records and projections, before any script runs", () => {
    expect(html).not.toContain("Simulating");
    for (const t of TEAM_IDS) {
      expect(html, t).toContain(`/team/${t}`);
      const w = Math.round(leagueOutlook()[t]!.wins);
      expect(html, t).toContain(`${w}-${82 - w}`);
    }
  });

  it("the sentence above the table names the two teams at the top of it", () => {
    for (const c of ["East", "West"] as const) expect(html).toContain(`the ${teamNickname(projectedFirst(c))} in the ${c}`);
  });

  it("and the numbers are the ones the browser would get: same seed, same count", () => {
    expect(seasonOutlook(BASE_CONTRACTS, STANDINGS_SIMS)).toEqual(leagueOutlook());
  });

  it("the page itself is built on the server", () => {
    const page = readFileSync(join(__dirname, "..", "app", "standings", "page.tsx"), "utf8");
    expect(page).not.toContain("use client");
  });
});

describe("a term page opens with what the search is for", () => {
  it("the minimum scale has every step, and the description has the salaries", () => {
    expect(minimumScale().map((r) => r.label)).toHaveLength(Object.keys(C.minimumSalaries).length);
    expect(minimumScale()).toHaveLength(11);
    const t = termBySlug("minimum-contract")!;
    expect(t.metaDescription).toContain(fmtFull(C.minimumSalaries[0]!));
    expect(t.metaDescription).toContain(fmtFull(C.minimumSalaries[10]!));
  });

  it("the second apron page names exactly the teams over it today", () => {
    const t = termBySlug("second-apron")!;
    const over = teamLines().filter((x) => x.apron > C.secondApron);
    for (const x of over) {
      expect(t.lead!.text).toContain(`the ${teamNickname(x.id)} at ${fmtM(x.apron)}`);
      expect(t.metaDescription).toContain(teamNickname(x.id));
    }
    for (const x of teamLines().filter((y) => y.apron <= C.secondApron)) {
      expect(t.lead!.text).not.toContain(`the ${teamNickname(x.id)} at `);
      expect(t.metaDescription).not.toContain(`the ${teamNickname(x.id)}`);
    }
  });

  it("a lead links to a page that exists", () => {
    for (const t of SEO_TERMS) if (t.lead) expect(postBySlug(t.lead.href.replace("/blog/", "")), t.slug).toBeDefined();
  });
});

// Bing's keyword tool, Dec 16, 2026, searches in three months: "nba transactions
// 2026" 345, "nba standings predictor" 219, "nba projected standings" 31.
describe("a title uses the words people search", () => {
  const layout = (p: string) => readFileSync(join(__dirname, "..", "app", p, "layout.tsx"), "utf8");

  it("standings: both the predictor and the projection", () => {
    expect(layout("standings")).toMatch(/title: "NBA Standings Predictor .*Projected Standings/);
  });

  it("transactions: starts with the search itself", () => {
    expect(layout("transactions")).toMatch(/title: "NBA Transactions 2026-27/);
  });

  it("and the descriptions rewritten with them fit in 160 characters", () => {
    for (const d of [termBySlug("second-apron")!, termBySlug("minimum-contract")!, postBySlug("nba-salary-cap-2027-28-projection")!])
      expect(d.metaDescription.length, d.metaDescription).toBeLessThanOrEqual(160);
  });
});

describe("the 2027-28 projection", () => {
  const post = postBySlug("nba-salary-cap-2027-28-projection")!;

  it("an apron moves by the fraction the cap does (Art. VII §2(a)(4)(iii), the agreement's own example)", () => {
    expect(scaledToCap(180_310_000, 134_000_000, 140_700_000) / 1e6).toBeCloseTo(189.326, 2);
    expect(scaledToCap(169_807_000, 134_000_000, 147_735_000) / 1e6).toBeCloseTo(187.212, 2);
  });

  it("and the same sum gives the second apron the league projected in June", () => {
    const { salaryCap, secondApron } = CAP_PROJECTION.previous;
    expect(Math.round(scaledToCap(C.secondApron, C.salaryCap, salaryCap) / 1e6) * 1e6).toBe(secondApron);
  });

  it("calls the aprons estimates wherever it opens with them", () => {
    expect(post.answer).toContain("estimates");
    expect(post.sections[0]!.rows!.filter((r) => /apron/i.test(r.label)).every((r) => r.label.includes("(estimate)"))).toBe(true);
  });

  it("is for the season after this one, and goes when that season starts", () => {
    expect(Number(CAP_PROJECTION.leagueYear.slice(0, 4))).toBe(2027);
    expect(C.salaryCap).toBeLessThan(CAP_PROJECTION.salaryCap);
  });
});
