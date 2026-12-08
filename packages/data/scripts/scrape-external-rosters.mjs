// Scrape all 30 Spotrac team cap tables via Firecrawl — every player's 2026-27
// cap hit, base salary, likely and unlikely incentives and guarantee, plus each
// team's dead money, cap holds and the page's own totals — as an INDEPENDENT
// roster to diff ours against.
//
// Sep 22 2026: the page's "1st Apron Summary / Total Allocations" is the number
// their apron tracker prints, and it decomposes exactly: active roster + dead
// money + unlikely incentives + the Art. VII §2(d)(1)(i)(F) addback for a
// 0/1-YOS free agent on a minimum (Toronto's $264,305 was Alijah Martin's;
// Denver's $1,091,658 was Alpha Diallo's). Cap holds are NOT in it. Knowing
// the parts is what lets a team gap be attributed rather than bounded.
//
//   node scripts/scrape-external-rosters.mjs           # all 30
//   node scripts/scrape-external-rosters.mjs MEM DAL   # just these
//
// The apron tracker (scrape-apron-tracker.mjs) says WHICH teams disagree and by
// how much. This says WHY: it is the player-level version, and a team total is
// only ever wrong because of the names under it. Memphis read $9.4M light and
// the reason was three rows — a veteran minimum we never had, a forward we had
// filed under the wrong team, and an offer sheet booked at the wrong year one.
//
// Thirty Firecrawl calls, so this is NOT part of the routine refresh. Run it
// when the tracker shows drift worth chasing.
//
// Like the tracker, nothing in the app reads the output. It is evidence, not
// input: Spotrac lags filings we have already booked (Harden) and we have found
// numbers where our sheet matched the beat writers and theirs did not.

import "./firecrawl-throttle.mjs";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { localToday } from "./today.mjs";
import { parseTeamPage } from "./parse-team-page.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "..", "src", "external-roster-check.json");
// The one thing this scrape feeds INTO the sheet: per-player incentives, which
// Basketball-Reference's contract table does not carry and which decide Apron
// Team Salary (Art. VII §2(e)(1)(i) adds unlikely bonuses back).
// --year=2027 reads a FUTURE season's tables instead (Spotrac's year/2027 is
// 2027-28) and writes only spotrac-cap-hits-2027.json — the filed salaries the
// sheet uses in place of back-solved later seasons. The 2026 pull is the one
// that also writes the outside-check file.
const SEASON_ARG = process.argv.find((a) => a.startsWith("--year="));
const SEASON = SEASON_ARG ? Number(SEASON_ARG.slice(7)) : 2026;
const CAP_HITS = join(__dirname, "..", "src", `spotrac-cap-hits-${SEASON}.json`);

const SLUGS = {
  ATL: "atlanta-hawks", BOS: "boston-celtics", BKN: "brooklyn-nets", CHA: "charlotte-hornets",
  CHI: "chicago-bulls", CLE: "cleveland-cavaliers", DAL: "dallas-mavericks", DEN: "denver-nuggets",
  DET: "detroit-pistons", GSW: "golden-state-warriors", HOU: "houston-rockets", IND: "indiana-pacers",
  LAC: "la-clippers", LAL: "los-angeles-lakers", MEM: "memphis-grizzlies", MIA: "miami-heat",
  MIL: "milwaukee-bucks", MIN: "minnesota-timberwolves", NOP: "new-orleans-pelicans",
  NYK: "new-york-knicks", OKC: "oklahoma-city-thunder", ORL: "orlando-magic",
  PHI: "philadelphia-76ers", PHX: "phoenix-suns", POR: "portland-trail-blazers",
  SAC: "sacramento-kings", SAS: "san-antonio-spurs", TOR: "toronto-raptors", UTA: "utah-jazz",
  WAS: "washington-wizards",
};

function getKey() {
  if (process.env.FIRECRAWL_API_KEY) return process.env.FIRECRAWL_API_KEY;
  const env = readFileSync(join(homedir(), ".env"), "utf8");
  const m = env.match(/FIRECRAWL_API_KEY=(\S+)/);
  if (!m) throw new Error("FIRECRAWL_API_KEY not found in env or ~/.env");
  return m[1];
}
const key = getKey();

// The page is read from its HTML (parse-team-page.mjs), and every page pulled
// is kept in a cache outside the repo. So when Spotrac changes the page, the
// reader can be fixed and re-run with --offline against the pages already
// paid for. On Dec 7, 2026 a redesign made all sixty pages unreadable and the
// run fetched every one of them before saying so; nothing was kept, and the
// fix needed them fetched again.
const CACHE = process.env.SPOTRAC_CACHE_DIR ?? join(tmpdir(), "apron-spotrac-pages");
mkdirSync(CACHE, { recursive: true });
const OFFLINE = process.argv.includes("--offline");
const cacheFile = (team) => join(CACHE, `${team}-${SEASON}.html`);

async function scrape(team, tries = 3) {
  if (OFFLINE) {
    try {
      return readFileSync(cacheFile(team), "utf8");
    } catch {
      return null;
    }
  }
  const url = `https://www.spotrac.com/nba/${SLUGS[team]}/cap/_/year/${SEASON}`;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch("https://api.firecrawl.dev/v2/scrape", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ url, formats: ["rawHtml"], onlyMainContent: false, maxAge: 0 }),
      });
      const j = JSON.parse(await res.text());
      if (j.success && j.data?.rawHtml) {
        writeFileSync(cacheFile(team), j.data.rawHtml);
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

const want = process.argv.slice(2).filter((a) => SLUGS[a]);
const teams = want.length ? want : Object.keys(SLUGS);
const PAGES_OUT = SEASON === 2026 ? OUT : join(__dirname, "..", "src", `.spotrac-pages-${SEASON}.json`);
const prior = (() => {
  try {
    return JSON.parse(readFileSync(PAGES_OUT, "utf8")).byTeam ?? {};
  } catch {
    return {};
  }
})();

const byTeam = { ...prior };
let failed = 0;
let read = 0;
/** Unreadable pages in a row before the run stops asking for more. */
const STOP_AFTER = 3;
for (const t of teams) {
  // If the first few pages are all unreadable, the page has changed, and the
  // other fifty-odd will say the same thing at a Firecrawl call apiece.
  if (!OFFLINE && read === 0 && failed >= STOP_AFTER) {
    console.error(
      `\nSTOPPED: the first ${failed} pages could not be read, so Spotrac's page has probably changed.\n` +
        `Not fetching the other ${teams.length - failed}. The pages pulled are in ${CACHE};\n` +
        `fix scripts/parse-team-page.mjs and re-run with --offline to check it against them.\n` +
        `The rest of the refresh does not need this step: "pnpm --filter @apron/data refresh" runs without it.`,
    );
    process.exitCode = 1;
    break;
  }
  const html = await scrape(t);
  if (!html) {
    console.error(`  ${t}  ${OFFLINE ? "not in the cache" : "FETCH FAILED"} — keeping any prior rows`);
    failed++;
    continue;
  }
  let page;
  try {
    page = parseTeamPage(html);
  } catch (e) {
    console.error(`  ${t}  parse threw: ${e?.message ?? e} — keeping prior`);
    failed++;
    continue;
  }
  // The page's own totals are the check: rows that do not add up to them
  // were read wrong, and the old page is better than a wrong one.
  if (page.problems.length) {
    console.error(`  ${t}  could not be read, keeping prior:\n${page.problems.map((x) => `         ${x}`).join("\n")}`);
    failed++;
    continue;
  }
  delete page.problems;
  read++;
  // The short rendering has cap hits and nothing else. A player whose cap
  // hit is what it was on the last full page keeps that page's base salary,
  // incentives and guarantee; one whose hit moved, or who is new, has only
  // the hit, and the run says who.
  let carriedNote = "";
  if (page.detail === "caps") {
    const before = prior[t] ?? {};
    const moved = [];
    const carry = (rows, old) =>
      rows.map((r) => {
        const was = (old ?? []).find((o) => o.name === r.name && o.cap === r.cap);
        if (!was) moved.push(r.name);
        return was ? { ...was } : r;
      });
    page.active = carry(page.active, before.active);
    page.holds = carry(page.holds, before.holds);
    page.dead = carry(page.dead, before.dead);
    page.exceptions = before.exceptions ?? [];
    carriedNote = `  (cap hits only; detail carried from the last full page${moved.length ? `, none for: ${moved.join(", ")}` : ""})`;
  }
  const n = page.active.length;
  // A team page that yields almost nothing parsed wrong; keep what we had.
  // This season every team carries at least a dozen contracts, so fewer than
  // eight is a broken parse. A future season is thinner: Denver's 2027-28
  // table went to seven players when Spotrac dropped DaRon Holmes's declined
  // option, and the floor of eight threw the correct page away three days
  // running and kept the one that still listed him.
  const floor = SEASON_ARG ? 5 : 8;
  if (n < floor || page.summary.apronTotal == null) {
    console.error(`  ${t}  parsed only ${n} players (apron ${page.summary.apronTotal ?? "?"}) — markup changed? keeping prior`);
    failed++;
    continue;
  }
  const sum = (xs, k) => xs.reduce((s, x) => s + (x[k] || 0), 0);
  const active = sum(page.active, "cap");
  byTeam[t] = page;
  console.log(
    `  ${t}  ${String(n).padStart(2)} players  active $${(active / 1e6).toFixed(1)}M  dead $${(sum(page.dead, "cap") / 1e6).toFixed(2)}M  unlikely $${(sum(page.active, "unlikely") / 1e6).toFixed(2)}M  apron $${(page.summary.apronTotal / 1e6).toFixed(1)}M${carriedNote}`,
  );
}

writeFileSync(
  PAGES_OUT,
  JSON.stringify(
    {
      source: "Spotrac team cap tables (via Firecrawl)",
      asOf: localToday(),
      note:
        "Player-level evidence for the team totals in external-cap-check.json, per team: the active table (cap hit, base, likely and unlikely incentives, guarantee, contract type), dead money, cap holds, and the page's own totals — `summary.apronTotal` is the apron tracker's figure and equals active + dead + unlikely + the 0/1-YOS minimum addback. Nothing in the app reads this; externalCapCheck.test.ts diffs against it. A name here we do not carry is a lead, not a verdict — Spotrac lags filings, their hold column keeps players who left the league years ago, and their 2026-27 column includes rows (non-guaranteed camp deals) we deliberately model differently.",
      byTeam,
    },
    null,
    2,
  ) + "\n",
);
console.log(`\nWrote ${Object.keys(byTeam).length} teams -> ${PAGES_OUT}${failed ? ` (${failed} failed)` : ""}`);

// Every active-roster row, keyed by normalized name (the join key league.ts
// uses), team kept for disambiguation. This file is an INPUT: the sheet reads
// each player's incentives from it, and a filed cap hit from it replaces a
// figure the sheet back-solved from a press-release total.
const normName = (name) =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.'’`-]/g, "").replace(/\b(jr|sr|ii|iii|iv|v)\b/g, "").replace(/\s+/g, " ").trim();
const byName = {};
for (const [team, page] of Object.entries(byTeam)) {
  if (!page.active) continue;
  for (const row of page.active) {
    if (!(row.cap > 0)) continue;
    const k = normName(row.name);
    if (byName[k] && byName[k].team !== team) console.error(`  cap hits: ${row.name} appears on ${byName[k].team} and ${team}`);
    byName[k] = { name: row.name, team, cap: row.cap, base: row.base, likely: row.likely, unlikely: row.unlikely, tradeBonus: row.tradeBonus, type: row.type, nonGuaranteed: row.nonGuaranteed };
  }
}
writeFileSync(
  CAP_HITS,
  JSON.stringify(
    {
      source: "Spotrac team cap tables (via Firecrawl)",
      asOf: localToday(),
      note:
        `Every ${SEASON}-${String((SEASON + 1) % 100).padStart(2, "0")} active-roster row on Spotrac's cap tables: ` + "`cap` is their cap hit (base + likely incentives), `unlikely` the bonuses Art. VII §3(d) excludes from Salary and §2(e)(1)(i) adds back for Apron Team Salary, `type` their contract label, `nonGuaranteed` when the guarantee column is blank. league.ts reads two things from it: the incentives, stamped on each player's 2026-27 row so the engine's apronTeamSalary reproduces their apron figure; and the cap hit, which replaces a figure the sheet only back-solved from a reported total when the two are within 25% (a filing beats a raise-shape assumption — Coby White's 3yr/$74M descends from $26.8M, Trae Young's starts at the max). Curated stated salaries and deemed minimums are never replaced. A re-run of scrape-external-rosters.mjs rewrites this file.",
      byName,
    },
    null,
    2,
  ) + "\n",
);
console.log(`Wrote ${Object.keys(byName).length} active rows -> ${CAP_HITS}`);
