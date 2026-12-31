// Real, current injury FACTS from Basketball-Reference's injury report — keyed
// by the same player id as the rest of the data. Not a probabilistic "injury
// prone" tag: the actual reported injury (torn ACL, out for season, etc.), its
// date, and the games he is expected to miss from here.
//   node scripts/scrape-injuries.mjs
// Output: src/player-injuries-2026.json
//   { byId: { id: { name, team, date, onset?, until?, desc, type, status, gamesOut, basis, back? } } }
//
// Four inputs, in this order: a reported return filed in injury-returns.json,
// the timeline in the report's own sentence, how many games the NBA's official
// report shows he has missed (injury-absences.json), and what usually happens
// to a player in his position (injury-calibration.json). injury-timeline.mjs
// is where they are weighed. A player listed out is never read as available.
//
// The official report also has players this list leaves out, and who is out of
// the next game. Games are counted on his own team's schedule.
import { load } from "cheerio";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { localToday } from "./today.mjs";
import { teamByName, teamName } from "./teams.mjs";
import { fetchRetry } from "./retry-fetch.mjs";
import { DAY, DAYS_PER_GAME, daysLeft, gamesMore, gamesOnSchedule, injuryType, isOut, saidOn } from "./injury-timeline.mjs";
import { absences, injuryIn, isInjury, isMajor, nameKey } from "./parse-injury-report.mjs";
import { dayReports, daysFrom, latestReport } from "./injury-report-pdf.mjs";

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
const ABSENCES = read("injury-absences.json");
const SCHEDULE = read("season-2027.json").games;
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
  return { back: /^\d/.test(r.back) ? localDay(r.back) : Infinity, none: r.back === "none", operation: r.back === "operation", filed: localDay(r.filed) };
}

/** The games a team has left, by date: everything not played yet. */
const gamesOf = (team) => SCHEDULE.filter((g) => g.homePts == null && (g.home === team || g.away === team)).map((g) => g.date).sort();

/** Games missed from here, and what that rests on. `league` is what the
 * official report has on him. */
function estimateOut(id, desc, date, onset, until, league, left) {
  const updated = new Date(date);
  if (isNaN(updated)) return { gamesOut: 0, status: "day-to-day", basis: "no date" };
  const filed = filedFor(id, desc, onset);
  const est = daysLeft({
    desc, updated, since: new Date(onset), today: TODAY, cal: CAL, filed: filed ?? undefined, until: until ? localDay(until) : undefined,
    official: league, absences: ABSENCES,
  });
  return outFrom(est, isOut(desc) || !!league?.outNext, filed, league?.left ?? left);
}

/** An estimate as the row's games, status and day back, on his team's schedule. */
function outFrom(est, listedOut, filed, left) {
  const { games, back } = gamesOnSchedule(est, left, TODAY, listedOut);
  const season = games > 0 && !back;
  const status = season ? (est.basis === "reported" && filed?.none ? "out (indefinitely)" : "out (season)") : games >= 5 ? "out (weeks)" : games > 0 ? "day-to-day" : "available";
  return { gamesOut: games, gamesLeft: left.length, status, basis: est.basis, ...(est.until ? { until: iso(est.until) } : {}), ...(back ? { back } : {}) };
}

/** What the NBA's report has on each player: games missed in the absence he is
 * in, with what, and whether he is out of the next one. */
async function officialReport() {
  const yesterday = iso(new Date(TODAY.getTime() - DAY / 2));
  if (TODAY <= SEASON_START) return {};
  const settled = absences(await dayReports(daysFrom(iso(new Date("2026-10-20T12:00:00")), yesterday)));
  const ny = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":").map(Number);
  const latest = await latestReport(iso(TODAY), { h: ny[0], m: ny[1] });
  if (latest) console.log(`  official report of ${latest.time}: ${latest.rows.length} rows`);
  const next = {};
  for (const r of latest?.rows ?? []) { const k = nameKey(r.name); if (!next[k] || r.date < next[k].date) next[k] = r; }
  const out = {};
  for (const k of new Set([...Object.keys(settled), ...Object.keys(next)])) {
    const games = settled[k]?.games ?? [], n = next[k];
    let i = games.length;
    while (i > 0 && games[i - 1].out) i--;
    const missed = games.length - i;
    const outNext = !!n && /Out|Doubtful/.test(n.status) && isInjury(n.reason);
    // Listed to play, or playing in the G League: the absence is over.
    const over = !!n && !outNext && (/Available|Probable/.test(n.status) || /G League/.test(n.reason));
    const reason = (outNext ? n.reason : missed ? games.at(-1).reason : "") || "";
    const team = n?.team ?? games.at(-1)?.team;
    out[k] = { name: settled[k]?.name ?? n.name, team, missed: over ? 0 : missed, since: games[i]?.day, major: isMajor(reason), reason, outNext, over, left: gamesOf(team) };
  }
  return out;
}

/** Ids for players this list leaves out, by name, from the rosters on file. */
function idsByName() {
  const ids = {};
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== "object") return;
    const id = x.playerId ?? x.id, name = x.playerName ?? x.name ?? x.player;
    if (typeof id === "string" && /^[a-z'.]+\d\d$/.test(id) && typeof name === "string") ids[nameKey(name)] ??= id;
    Object.values(x).forEach(walk);
  };
  for (const f of ["contracts-2025-26.json", "rookies-2026.json", "signings.json"]) walk(read(f));
  for (const [id, v] of Object.entries(PREV)) ids[nameKey(v.name)] ??= id;
  return ids;
}

async function main() {
  const res = await fetchRetry(URL, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const $ = load(await res.text());
  const official = await officialReport();
  const seen = new Set();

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
    const league = official[nameKey(name)];
    seen.add(nameKey(name));
    const est = estimateOut(id, desc, date, onset, sameInjury ? was.until : undefined, league, gamesOf(teamByName(team)));
    if (est.gamesOut >= 5) majors++;
    byId[id] = { name, team, date, ...(onset !== date ? { onset } : {}), desc: desc.slice(0, 200), type, ...est };
  });

  // Out of the next game and not on the list above.
  const ids = idsByName(), unknown = [];
  for (const [k, l] of Object.entries(official)) {
    if (seen.has(k) || !l.outNext) continue;
    const id = ids[k];
    if (!id) { unknown.push(l.name); continue; }
    const games = gamesMore(ABSENCES, l);
    const what = injuryIn(l.reason);
    const day = TODAY.toDateString().replace(/^(\w+) (\w+) 0?(\d+) /, "$1, $2 $3, ");
    const first = l.since ? localDay(l.since).toDateString().replace(/^(\w+) (\w+) 0?(\d+) /, "$1, $2 $3, ") : day;
    const [last, given] = l.name.split(", ");
    byId[id] = {
      name: `${given} ${last}`, team: teamName(l.team), date: day, ...(first !== day ? { onset: first } : {}),
      desc: `Out (${what}) - The NBA's injury report has him out of the next game${l.missed ? `, after ${l.missed} missed` : ""}.`, type: what,
      ...outFrom({ days: games * DAYS_PER_GAME, games, basis: "games missed so far" }, true, null, l.left),
    };
  }
  if (unknown.length) console.log(`  out on the official report, no id on file: ${unknown.join(", ")}`);

  const asOf = localToday();
  writeFileSync(OUT, JSON.stringify({ source: "Basketball-Reference injury report and the NBA's official one", asOf, gamesLeft: GAMES_LEFT, byId }, null, 2) + "\n");
  const total = Object.keys(byId).length;
  console.log(`Wrote ${total} injury records -> ${OUT} (${majors} out five games or more)`);
  const bleed = Object.entries(byId).filter(([, v]) => v.gamesOut >= 5).sort((a, b) => b[1].gamesOut - a[1].gamesOut);
  for (const [id, v] of bleed) console.log(`  ${id.padEnd(11)} ${v.name.padEnd(20)} ${v.type.padEnd(14)} ~${v.gamesOut}g out — ${v.back ?? v.status} (${v.basis})`);
  // A filed return nobody is listed for has done its job.
  const idle = Object.keys(RETURNS).filter((id) => !byId[id]);
  if (idle.length) console.log(`  filed returns no longer on the report: ${idle.map((id) => RETURNS[id].name).join(", ")}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
