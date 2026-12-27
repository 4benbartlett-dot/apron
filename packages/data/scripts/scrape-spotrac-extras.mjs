// Spotrac's upcoming decisions: options, guarantee dates, qualifying offers,
// and the day each player's extension window opens. One page has them all.
//
//   node packages/data/scripts/scrape-spotrac-extras.mjs
//   node packages/data/scripts/scrape-spotrac-extras.mjs --offline
//
// The page is read by column name (parse-upcoming.mjs) and refused if any row
// of it does not come out as a decision with a day.

import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseUpcoming } from "./parse-upcoming.mjs";
import { CACHE, fetchPage } from "./spotrac-page.mjs";
import { localToday } from "./today.mjs";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const today = localToday();
const html = await fetchPage("https://www.spotrac.com/nba/transactions/upcoming", "upcoming");
if (!html) {
  console.error("ABORT: the page could not be had. Nothing was written.");
  process.exit(1);
}
const { rows, problems } = parseUpcoming(html, today);
if (problems.length || !rows.length) {
  console.error(`ABORT: ${problems.length} of the page's rows could not be read. Nothing was written.`);
  for (const p of problems.slice(0, 12)) console.error(`  ${p}`);
  console.error(`The page is in ${CACHE}; fix scripts/parse-upcoming.mjs and re-run with --offline.`);
  process.exit(1);
}

const save = (file, out) => {
  const path = join(SRC, file);
  writeFileSync(`${path}.tmp`, JSON.stringify({ rows: out }, null, 2));
  renameSync(`${path}.tmp`, path);
  console.log(`${file}: ${out.length} rows`);
};
save("upcoming-deadlines.json", rows);

// The page lists windows still to open, and a player leaves it the day his
// does. So a window that had opened by today is kept from the last pull (the
// board's extend button needs it), and one still ahead has to be on the page.
const iso = (mdy) => {
  const [m, d, y] = mdy.split("/");
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
};
const ahead = rows.filter((r) => r.kind === "EXTENSION ELIGIBLE");
const listed = new Set(ahead.map((r) => r.player));
const prior = JSON.parse(readFileSync(join(SRC, "extension-eligible.json"), "utf8")).rows;
const opened = prior.filter((r) => iso(r.date) <= today && !listed.has(r.player)).map(({ pos: _pos, ...r }) => r);
save("extension-eligible.json", [...opened, ...ahead]);
