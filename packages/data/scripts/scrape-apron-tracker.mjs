// Scrape Spotrac's league-wide 2026-27 APRON TRACKER via Firecrawl — every
// team's apron allocation, and whether Spotrac shows it hard-capped.
//
//   node scripts/scrape-apron-tracker.mjs
//
// Why this exists. Every other file here is an INPUT: contracts, transactions,
// exceptions, the things our team salary is computed FROM. This one is the
// only OUTPUT check — an independent party's answer to the same question, for
// all 30 teams at once, so a disagreement surfaces as a number instead of
// waiting for someone to tweet about the one team we happened to look at.
//
// It is deliberately not wired into the app. Nothing renders from it and no
// projection reads it; externalCapCheck.test.ts diffs against it and that is
// all. Their number is not automatically the right one — we have already found
// cases where ours reproduces the beat writers and theirs lags a filing — but
// an unexplained gap is a lead, and a gap we have explained belongs written
// down next to the explanation.

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { localToday } from "./today.mjs";
import { fetchPage, CACHE, OFFLINE } from "./spotrac-page.mjs";
import { parseApronTracker } from "./parse-apron-tracker.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "..", "src", "external-cap-check.json");
const URL_ = "https://www.spotrac.com/nba/apron/_/year/2026";

const html = await fetchPage(URL_, "apron-tracker-2026");
if (html == null) {
  console.error(`\nABORT: ${OFFLINE ? `the apron tracker is not in the cache (${CACHE})` : "could not fetch the apron tracker"}. ${OUT} left untouched.`);
  process.exit(1);
}

// The reading is in parse-apron-tracker.mjs: by column name, each team named
// by its link, and checked against the table itself. A partial read is worse
// than none: it would look like thirty agreements and a handful of silently
// missing teams. All or nothing.
const { byTeam, lines, problems } = parseApronTracker(html);
if (problems.length) {
  console.error(
    `\nABORT: the apron tracker could not be read:\n${problems.map((x) => `  ${x}`).join("\n")}\n` +
      `The page is in ${CACHE}; fix scripts/parse-apron-tracker.mjs and re-run with --offline. ${OUT} left untouched.`,
  );
  process.exit(1);
}
const n = Object.keys(byTeam).length;
const { firstApron, secondApron } = lines;

writeFileSync(
  OUT,
  JSON.stringify(
    {
      source: "Spotrac NBA Team Apron Tracker (via Firecrawl)",
      url: URL_,
      asOf: localToday(),
      note:
        "An INDEPENDENT answer to the same question our sheet computes, for all 30 teams. Nothing in the app reads this; externalCapCheck.test.ts diffs against it so a disagreement is a number rather than a surprise. Their figure is not automatically correct — ours has reproduced beat-writer numbers Spotrac lagged on — but an unexplained gap is a lead.",
      lines: { firstApron, secondApron },
      byTeam,
    },
    null,
    2,
  ) + "\n",
);

console.log(`Wrote ${n} teams -> ${OUT}`);
console.log(`  1st apron $${firstApron.toLocaleString()} · 2nd apron $${secondApron.toLocaleString()}`);
for (const [t, v] of Object.entries(byTeam).sort((a, b) => b[1].apronSalary - a[1].apronSalary).slice(0, 5))
  console.log(`  ${t} $${v.apronSalary.toLocaleString()}`);
