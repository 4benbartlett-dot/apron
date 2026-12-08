// Fetch a Spotrac page's HTML through Firecrawl (Spotrac 403s a direct
// request), keeping every page pulled.
//
// The cache is outside the repo, in $TMPDIR/apron-spotrac-pages unless
// SPOTRAC_CACHE_DIR says otherwise. When Spotrac changes a page, its reader
// is fixed and re-run with --offline against the page already paid for.

import "./firecrawl-throttle.mjs";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

export const CACHE = process.env.SPOTRAC_CACHE_DIR ?? join(tmpdir(), "apron-spotrac-pages");
export const OFFLINE = process.argv.includes("--offline");
mkdirSync(CACHE, { recursive: true });

function getKey() {
  if (process.env.FIRECRAWL_API_KEY) return process.env.FIRECRAWL_API_KEY;
  const m = readFileSync(join(homedir(), ".env"), "utf8").match(/FIRECRAWL_API_KEY=(\S+)/);
  if (!m) throw new Error("FIRECRAWL_API_KEY not found in env or ~/.env");
  return m[1];
}

export const cacheFile = (name) => join(CACHE, `${name}.html`);

/**
 * The page's HTML, or null when it could not be had. `name` is the page's
 * name in the cache. With --offline the cache is the only source.
 */
export async function fetchPage(url, name, tries = 3) {
  if (OFFLINE) {
    try {
      return readFileSync(cacheFile(name), "utf8");
    } catch {
      return null;
    }
  }
  const key = getKey();
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch("https://api.firecrawl.dev/v2/scrape", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ url, formats: ["rawHtml"], onlyMainContent: false, maxAge: 0 }),
      });
      const j = JSON.parse(await res.text());
      if (j.success && j.data?.rawHtml) {
        writeFileSync(cacheFile(name), j.data.rawHtml);
        return j.data.rawHtml;
      }
    } catch (e) {
      // A dropped connection (ECONNRESET mid-run) is a retry, not a crash.
      console.error(`  retry ${i + 1}/${tries} for ${url}: ${e?.cause?.code ?? e?.message ?? e}`);
    }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  return null;
}
