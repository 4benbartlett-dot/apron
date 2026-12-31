import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TEAM_IDS, teamMeta, teamNickname } from "@/lib/league";
import { SEO_TERMS, SITE, teamSheetMeta, teamSlug } from "@/lib/seo";
import { blogPosts } from "@/lib/blog";
import sitemap from "@/app/sitemap";
import { DAILY_ON } from "@/lib/dailyOn";
import { cardImage, pageCard } from "@/lib/pageCard";

// Bing Webmaster Tools, Nov 14, 2026: "There are too many pages with
// identical titles" and "identical meta descriptions". The thirty team pages
// (/team/BOS and the rest) are client components, which can't export
// metadata, so each one carried the homepage's title and description and no
// canonical URL. A layout beside the page gives each its own.
describe("each team's cap-sheet page has its own title and description", () => {
  const metas = TEAM_IDS.map((id) => ({ id, ...teamSheetMeta(id) }));

  it("thirty titles and thirty descriptions, no two alike", () => {
    expect(new Set(metas.map((m) => m.title)).size).toBe(30);
    expect(new Set(metas.map((m) => m.description)).size).toBe(30);
  });

  it("each names its team, fits a search result, and points at itself", () => {
    for (const m of metas) {
      expect(m.title, m.id).toContain(teamMeta(m.id).name);
      expect(m.title.length, m.title).toBeLessThanOrEqual(70);
      expect(m.description, m.id).toContain(teamMeta(m.id).name);
      expect(m.description.length, m.description).toBeGreaterThan(90);
      expect(m.description.length, m.description).toBeLessThanOrEqual(160);
      expect(m.canonical).toBe(`${SITE}/team/${m.id}`);
    }
  });

  it("and is not the trade-machine page's title for the same team", () => {
    for (const m of metas) {
      expect(m.title).not.toContain("Trade Machine");
      expect(m.title).not.toBe(`${teamNickname(m.id)} Trade Machine — 2026 Cap Sheet, Exceptions & Hard Cap`);
    }
  });

  it("the layout that applies it exists, since the page itself can't", () => {
    const dir = join(__dirname, "..", "app", "team", "[id]");
    expect(readFileSync(join(dir, "page.tsx"), "utf8").startsWith('"use client"')).toBe(true);
    const layout = readFileSync(join(dir, "layout.tsx"), "utf8");
    expect(layout).toMatch(/export async function generateMetadata/);
    expect(layout).toMatch(/teamSheetMeta/);
  });
});

// Bing Webmaster Tools, Dec 3, 2026: "Title too long" on nine pages (it wants
// fewer than 70 characters; /standings ran to 82) and "The <h1> tag is
// missing" on the homepage, whose headline was drawn only after the saved
// session loaded in the browser.
describe("a page title fits a search result", () => {
  const MAX = 69;
  const app = join(__dirname, "..", "app");

  it("every term page and every blog post", () => {
    for (const t of SEO_TERMS) expect(t.metaTitle.length, t.metaTitle).toBeLessThanOrEqual(MAX);
    for (const p of blogPosts()) expect(p.metaTitle.length, p.metaTitle).toBeLessThanOrEqual(MAX);
  });

  it("every team's trade machine", () => {
    const tail = " Trade Machine — 2026 Cap Sheet, Exceptions & Hard Cap";
    expect(readFileSync(join(app, "teams", "[team]", "trade-machine", "page.tsx"), "utf8")).toContain(`\`\${t.nickname}${tail}\``);
    for (const id of TEAM_IDS) expect(`${teamNickname(id)}${tail}`.length, id).toBeLessThanOrEqual(MAX);
  });

  it("every title written out in a page or layout file", () => {
    const files = (readdirSync(app, { recursive: true }) as string[]).filter((f) => /(^|\/)(page|layout)\.tsx$/.test(f));
    const titles = files.flatMap((f) =>
      [...readFileSync(join(app, f), "utf8").matchAll(/^ {2,4}title: "([^"]+)",$/gm)].map((m) => ({ f, title: m[1]! })),
    );
    expect(titles.length).toBeGreaterThan(10);
    for (const t of titles) expect(t.title.length, `${t.f}: ${t.title}`).toBeLessThanOrEqual(MAX);
  });

  it("and no two term or blog titles are the same", () => {
    const all = [...SEO_TERMS.map((t) => t.metaTitle), ...blogPosts().map((p) => p.metaTitle)];
    expect(new Set(all).size).toBe(all.length);
  });
});

// Dec 30, 2026: 65 of 95 pages had a description longer than a search result
// shows, and 81 named no picture for a link to unfurl with.
describe("a page's description and its picture", () => {
  const app = join(__dirname, "..", "app");
  const files = (readdirSync(app, { recursive: true }) as string[]).filter((f) => /(^|\/)(page|layout)\.tsx$/.test(f));

  it("no description runs past what a search result shows", () => {
    for (const t of SEO_TERMS) expect(t.metaDescription.length, t.metaDescription).toBeLessThanOrEqual(160);
    for (const p of blogPosts()) expect(p.metaDescription.length, p.metaDescription).toBeLessThanOrEqual(160);
    const written = files.flatMap((f) =>
      [...readFileSync(join(app, f), "utf8").matchAll(/^ {2,4}description:\s+"([^"]+)",$/gm)].map((m) => ({ f, text: m[1]! })),
    );
    expect(written.length).toBeGreaterThan(5);
    for (const w of written) expect(w.text.length, `${w.f}: ${w.text}`).toBeLessThanOrEqual(160);
  });

  it("every article, term and team page has a card, and one that isn't a page has none", () => {
    for (const p of blogPosts()) expect(pageCard(`blog/${p.slug}`)?.title).toBe(p.title);
    for (const t of SEO_TERMS) expect(pageCard(`terms/${t.slug}`)?.title).toBe(t.question);
    for (const id of TEAM_IDS) {
      expect(pageCard(`team/${id}`)?.title).toBe(teamMeta(id).name);
      expect(pageCard(`machine/${teamSlug(id)}`)?.payroll).toBe(pageCard(`team/${id}`)?.payroll);
    }
    for (const x of ["", "blog/nope", "team/XYZ", "machine/nope", "admin/x"]) expect(pageCard(x), x).toBeNull();
    expect(cardImage("team/BOS", "x").url).toMatch(/^\/api\/og\?page=team\/BOS&v=2/);
  });

  // `openGraph` on a page replaces the site's, picture and all.
  it("a page that sets openGraph sets the picture with it", () => {
    for (const f of files) {
      const src = readFileSync(join(app, f), "utf8");
      if (/openGraph:/.test(src)) expect(src, f).toMatch(/images:/);
    }
  });
});

describe("the homepage headline", () => {
  const src = readFileSync(join(__dirname, "..", "components", "OffseasonSim.tsx"), "utf8");

  it("is the board's only <h1>, and is built before the wait for the saved session", () => {
    expect(src.match(/<h1[\s>]/g)).toHaveLength(1);
    const firstReturn = src.indexOf("if (!ready || board.length === 0) {\n    return (");
    expect(firstReturn).toBeGreaterThan(0);
    expect(src.indexOf("<h1")).toBeLessThan(firstReturn);
    expect(src.slice(firstReturn, firstReturn + 400)).toContain("{headBlock}");
  });
});

describe("the sitemap", () => {
  it("lists the Daily only while it is on the site", () => {
    expect(urls.some((u) => u.endsWith("/daily"))).toBe(DAILY_ON);
  });

  const urls = sitemap().map((e) => e.url);

  it("lists every team's cap sheet and every team's trade machine, once each", () => {
    for (const id of TEAM_IDS) {
      expect(urls, id).toContain(`${SITE}/team/${id}`);
      expect(urls, id).toContain(`${SITE}/teams/${teamSlug(id)}/trade-machine`);
    }
    expect(new Set(urls).size).toBe(urls.length);
  });
});

// IndexNow: the site proves a "these pages changed" request is its own by
// serving a key file whose name is the key.
describe("the IndexNow key file", () => {
  const pub = join(__dirname, "..", "public");
  const keys = readdirSync(pub).filter((f) => /^[a-f0-9]{32}\.txt$/.test(f));

  it("is one file, named for the key it contains", () => {
    expect(keys).toHaveLength(1);
    expect(readFileSync(join(pub, keys[0]!), "utf8").trim()).toBe(keys[0]!.replace(/\.txt$/, ""));
  });

  it("has the script that sends the request", () => {
    expect(existsSync(join(__dirname, "..", "..", "..", "packages", "data", "scripts", "indexnow.mjs"))).toBe(true);
  });
});
