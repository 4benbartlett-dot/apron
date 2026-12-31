// How many more games does a player miss when his team gives no date?
//
// Measured on every absence in the NBA's own injury report last season, and
// scored on this one, which the numbers have not seen. For each game missed
// hurt: how many he had missed already, whether the injury was a tear, a break
// or an operation (`major`), and how many more he went on to miss. The figure
// is the median (Kaplan-Meier: a player still out when the reports end is
// known only to have missed at least that many), one row a player a band.
//
// The score is over every day this repo pulled the injury list this season,
// in games: what the rules said, against what he then missed.
//
//   node scripts/calibrate-absences.mjs [--through=2026-12-29]
//   Output: src/injury-absences.json

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { daysLeft, gamesOnSchedule, isOut, saidOn, statedDays } from "./injury-timeline.mjs";
import { absences, isMajor, nameKey } from "./parse-injury-report.mjs";
import { dayReports, daysFrom } from "./injury-report-pdf.mjs";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const ROOT = join(SRC, "..", "..", "..");
const FILE = "packages/data/src/player-injuries-2026.json";
const THROUGH = process.argv.find((a) => a.startsWith("--through="))?.slice(10) ?? "2026-12-29";
const FIT = ["2025-10-21", "2026-04-12"];
const OPENING = "2026-10-20";
const BANDS = [1, 3, 7, 15, 30, 999];
const SCHEDULE = JSON.parse(readFileSync(join(SRC, "season-2027.json"), "utf8")).games;

function medianMore(ev) {
  const s = ev.slice().sort((a, b) => a.more - b.more || Number(b.back) - Number(a.back));
  let left = 1;
  for (let i = 0; i < s.length; i++) {
    if (s[i].back) left *= 1 - 1 / (s.length - i);
    if (left <= 0.5 + 1e-9) return s[i].more;
  }
  return 40;
}

function fit(players) {
  const cells = {};
  for (const [id, { games }] of Object.entries(players))
    for (let i = 0; i < games.length; i++) {
      if (!games[i].out || games[i - 1]?.out) continue;
      let j = i;
      while (games[j]?.out) j++;
      for (let g = i; g < j; g++) {
        const key = `${isMajor(games[g].reason) ? "major" : "minor"}${BANDS.findIndex((b) => g - i + 1 <= b)}`;
        const was = (cells[key] ??= {})[id];
        if (!was || was.missed > g - i + 1) cells[key][id] = { missed: g - i + 1, more: j - g - 1, back: j < games.length };
      }
      i = j;
    }
  const table = (kind) => BANDS.map((to, k) => { const v = Object.values(cells[`${kind}${k}`] ?? {}); return { to, more: medianMore(v), players: v.length }; });
  return { minor: table("minor"), major: table("major") };
}

const last = absences(await dayReports(daysFrom(...FIT)));
const now = absences(await dayReports(daysFrom(OPENING, THROUGH)));
const table = fit(last);

// Every pull of the injury list this season, from git.
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
const pulls = new Map();
for (const h of git("log", "--reverse", "--format=%h", "--", FILE).trim().split("\n")) {
  const f = JSON.parse(git("show", `${h}:${FILE}`));
  if (f.asOf >= OPENING && f.asOf <= THROUGH) pulls.set(f.asOf, f.byId);
}
const cal = JSON.parse(readFileSync(join(SRC, "injury-calibration.json"), "utf8"));
const rows = [], since = {};
for (const day of [...pulls.keys()].sort())
  for (const [id, v] of Object.entries(pulls.get(day))) {
    const updated = new Date(v.date), said = saidOn(v.desc, updated);
    since[id] = Math.min(new Date(v.onset ?? v.date), said, since[id] ?? Infinity);
    const games = now[nameKey(v.name)]?.games;
    const i = games?.findIndex((g) => g.day >= day) ?? -1;
    if (i < 0) continue;
    let j = i, h = i;
    while (games[j]?.out) j++;
    while (h > 0 && games[h - 1].out) h--;
    const official = { missed: i - h, major: i > h && isMajor(games[i - 1].reason) };
    const x = { desc: v.desc, updated, since: new Date(since[id]), today: new Date(`${day}T00:00:00`), cal };
    const ahead = SCHEDULE.filter((g) => g.date >= day && (g.home === games[i].team || g.away === games[i].team)).map((g) => g.date).sort();
    const inGames = (est) => gamesOnSchedule(est, ahead, x.today, isOut(v.desc)).games;
    const stated = statedDays(v.desc, said);
    if (stated === Infinity) continue;
    rows.push({
      id, dated: stated != null, out: isOut(v.desc), missed: j - i, back: j < games.length,
      site: v.gamesOut, before: inGames(daysLeft(x)), after: inGames(daysLeft({ ...x, official, absences: table })),
    });
  }
const off = (r, g) => (r.back ? Math.abs(r.missed - g) : Math.max(0, r.missed - g));
const score = (rs, k) => +(rs.reduce((t, r) => t + off(r, r[k]), 0) / rs.length).toFixed(2);
const noDate = rows.filter((r) => r.out && !r.dated);
const out = {
  source: "The NBA's official injury reports, one evening and one late report a day",
  fittedOn: { season: "2025-26", from: FIT[0], through: FIT[1], players: Object.keys(last).length },
  ...table,
  heldOut: {
    season: "2026-27", through: THROUGH, pulls: pulls.size, rows: rows.length,
    unit: "games a player's absence was wrong by, over every day he was on the injury list and not out for the season",
    asPublished: score(rows, "site"), before: score(rows, "before"), after: score(rows, "after"),
    noDate: { rows: noDate.length, before: score(noDate, "before"), after: score(noDate, "after") },
  },
};
writeFileSync(join(SRC, "injury-absences.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out.heldOut, null, 1), table.minor.map((b) => `${b.to}:${b.more}`).join(" "), "|", table.major.map((b) => `${b.to}:${b.more}`).join(" "));
