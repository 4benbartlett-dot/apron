// Real, current injury FACTS from Basketball-Reference's injury report — keyed
// by the same player id as the rest of the data. Not a probabilistic "injury
// prone" tag: the actual reported injury (torn ACL, out for season, etc.), its
// date, and the games he is expected to miss from here.
//   node scripts/scrape-injuries.mjs
// Output: src/player-injuries-2026.json
//   { byId: { id: { name, team, date, onset?, until?, desc, type, status, gamesOut, basis, back? } } }
//
// Three inputs, in this order: a reported return filed in injury-returns.json,
// the timeline in the report's own sentence, and what usually happens to a
// player in his position (injury-calibration.json). injury-timeline.mjs is
// where they are weighed. A player listed out is never read as available.
import { load } from "cheerio";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { localToday } from "./today.mjs";
import { fetchRetry } from "./retry-fetch.mjs";
import { DAY, daysLeft, injuryType, isOut, saidOn } from "./injury-timeline.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "..", "src", "player-injuries-2026.json");
const URL = "https://www.basketball-reference.com/friv/injuries.fcgi";
/** The last pull, for when each injury was first listed and what was said then. */
const PREV = (() => {
  try { return JSON.parse(readFileSync(OUT, "utf8")).byId ?? {}; } catch { return {}; }
})();
const read = (f) => JSON.parse(readFileSync(join(__dirname, "..", "src", f), "utf8"));
const CAL = read("injury-calibration.json");
const RETURNS = read("injury-returns.json").byId;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36";

// 2026-27 regular season window (for translating a recovery date into games missed).
const SEASON_START = new Date("2026-10-20");
const SEASON_END = new Date("2027-04-12");
const SEASON_DAYS = (SEASON_END - SEASON_START) / 86400000;
// Games are counted from the later of opening night and the day of the pull:
// once the season is on, `gamesOut` is the games he is expected to miss from
// here, which is what the projection (and the simulator, which plays only the
// games left) needs. In the offseason it is the games he misses to start it.
// `gamesLeft` (top of the file) is the same count for a healthy player, so
// gamesOut / gamesLeft is the share of what's left he misses. 82 − gamesOut
// is not: by Nov 2 a season-ending injury is 75 out of 75, not 75 of 82.
const FROM = new Date(Math.max(SEASON_START.getTime(), Date.now()));
const GAMES_LEFT = Math.round(((SEASON_END - FROM) / DAY / SEASON_DAYS) * 82);

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const localDay = (s) => new Date(`${s}T00:00:00`);
const TODAY = localDay(localToday());

/** The filed return for this listing. One filed before he was listed was for
 * an earlier injury; one for another part of the body is for another injury. */
function filedFor(id, desc, onset) {
  const r = RETURNS[id];
  if (!r || !desc.toLowerCase().includes(r.injury.toLowerCase()) || localDay(r.filed) < new Date(onset)) return null;
  return { back: /^\d/.test(r.back) ? localDay(r.back) : Infinity, none: r.back === "none", filed: localDay(r.filed) };
}

/** Games missed from here, and what that rests on. */
function estimateOut(id, desc, date, onset, until) {
  const updated = new Date(date);
  if (isNaN(updated)) return { gamesOut: 0, status: "day-to-day", basis: "no date" };
  const filed = filedFor(id, desc, onset);
  const est = daysLeft({ desc, updated, since: new Date(onset), today: TODAY, cal: CAL, filed: filed ?? undefined, until: until ? localDay(until) : undefined });
  const back = est.days === Infinity ? SEASON_END : new Date(Math.max(FROM, TODAY.getTime() + est.days * DAY));
  const end = back > SEASON_END ? SEASON_END : back;
  const counted = Math.round(((end - FROM) / DAY / SEASON_DAYS) * 82);
  // Listed out is at least the next game.
  const gamesOut = Math.min(GAMES_LEFT, Math.max(isOut(desc) ? 1 : 0, counted));
  const season = end >= SEASON_END;
  const status = season ? (est.basis === "reported" && filed?.none ? "out (indefinitely)" : "out (season)") : gamesOut >= 5 ? "out (weeks)" : gamesOut > 0 ? "day-to-day" : "available";
  return { gamesOut, status, basis: est.basis, ...(est.until ? { until: iso(est.until) } : {}), ...(!season && gamesOut > 0 ? { back: iso(end) } : {}) };
}

async function main() {
  const res = await fetchRetry(URL, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const $ = load(await res.text());

  const byId = {};
  let majors = 0;
  $("#injuries tbody tr").each((_, tr) => {
    const $tr = $(tr);
    const href = $tr.find('a[href*="/players/"]').first().attr("href") || "";
    const id = (href.match(/\/players\/\w\/([^.]+)\.html/) || [])[1];
    if (!id) return;
    const name = $tr.find('a[href*="/players/"]').first().text().trim();
    const team = $tr.find('[data-stat="team_name"]').text().trim() || $tr.find("td").eq(0).text().trim();
    const date = $tr.find('[data-stat="date_update"]').text().trim() || $tr.find("td").eq(1).text().trim();
    const desc = $tr.find('[data-stat="note"]').text().trim() || $tr.find("td").last().text().trim();

    const type = injuryType(desc);
    // Same player, same body part, still on the report: keep the earliest
    // date this file has seen for it (see estimateOut).
    const was = PREV[id];
    const sameInjury = was && (was.type === type || (/achilles/i.test(was.desc ?? "") && /achilles/i.test(desc)) || (/acl/i.test(was.desc ?? "") && /acl/i.test(desc)));
    const earliest = [was?.onset, was?.date].filter(Boolean).map((x) => [x, new Date(x).getTime()]).filter(([, t]) => !isNaN(t)).sort((a, b) => a[1] - b[1])[0]?.[0];
    // An old sentence says when it was said, and he was hurt by then.
    const said = saidOn(desc, new Date(date));
    const first = sameInjury && earliest && new Date(earliest) < new Date(date) ? earliest : date;
    const onset = said < new Date(first) ? said.toDateString().replace(/^(\w+) (\w+) 0?(\d+) /, "$1, $2 $3, ") : first;
    const est = estimateOut(id, desc, date, onset, sameInjury ? was.until : undefined);
    if (est.gamesOut >= 5) majors++;
    byId[id] = { name, team, date, ...(onset !== date ? { onset } : {}), desc: desc.slice(0, 200), type, ...est };
  });

  const asOf = localToday();
  writeFileSync(OUT, JSON.stringify({ source: "Basketball-Reference injury report", asOf, gamesLeft: GAMES_LEFT, byId }, null, 2) + "\n");
  const total = Object.keys(byId).length;
  console.log(`Wrote ${total} injury records -> ${OUT} (${majors} out five games or more)`);
  const bleed = Object.entries(byId).filter(([, v]) => v.gamesOut >= 5).sort((a, b) => b[1].gamesOut - a[1].gamesOut);
  for (const [id, v] of bleed) console.log(`  ${id.padEnd(11)} ${v.name.padEnd(20)} ${v.type.padEnd(14)} ~${v.gamesOut}g out — ${v.back ?? v.status} (${v.basis})`);
  // A filed return nobody is listed for has done its job.
  const idle = Object.keys(RETURNS).filter((id) => !byId[id]);
  if (idle.length) console.log(`  filed returns no longer on the report: ${idle.map((id) => RETURNS[id].name).join(", ")}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
