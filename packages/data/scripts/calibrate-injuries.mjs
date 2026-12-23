// How long does an injured player stay out when nobody says, or after the date
// somebody gave has gone by?
//
// Measured on this repo's own history: every in-season pull of the injury
// report is in git, so each player listed out on one day can be followed
// through the later pulls until he is no longer listed out. The day he came
// off is taken as halfway between the last pull that had him out and the first
// that did not. A player still out at the last pull counts as out at least
// that long (Kaplan-Meier), not as returned. One row per player per group.
//
//   noTimeline    listed out, no timeline in the sentence: median days more, by
//                 how many days he had been out already
//   statedFloor   listed out with a timeline that has ten days or less to run,
//                 or has run out: median days more
//
// Scored on players the numbers were not fitted on (two halves, each scored by
// the other's fit), against what the reader did before, in games missed. The
// reported returns (injury-returns.json) are not used here.
//
//   node scripts/calibrate-injuries.mjs     # Output: src/injury-calibration.json

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DAY, daysLeft, isOut, saidOn, statedDays } from "./injury-timeline.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..", "..");
const FILE = "packages/data/src/player-injuries-2026.json";
const OUT = join(__dirname, "..", "src", "injury-calibration.json");
const OPENING = "2026-10-20";
/** Pulls after this one are read by the rules being measured. */
const THROUGH = process.argv.find((a) => a.startsWith("--through="))?.slice(10) ?? "2026-12-23";
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
const day = (iso) => new Date(`${iso}T00:00:00`);
const GAMES_PER_DAY = 82 / 174;

const byDay = new Map();
for (const h of git("log", "--reverse", "--format=%h", "--", FILE).trim().split("\n")) {
  const f = JSON.parse(git("show", `${h}:${FILE}`));
  if (f.asOf >= OPENING && f.asOf <= THROUGH) byDay.set(f.asOf, f.byId);
}
const days = [...byDay.keys()].sort();

const rows = [];
const since = new Map();
days.forEach((a, i) => {
  const now = byDay.get(a);
  for (const id of [...since.keys()]) if (!now[id] || !isOut(now[id].desc)) since.delete(id);
  for (const [id, v] of Object.entries(now)) {
    if (!isOut(v.desc)) continue;
    const seen = Math.min(new Date(v.onset ?? v.date), saidOn(v.desc, new Date(v.date)), since.get(id) ?? Infinity);
    since.set(id, seen);
    if (i === days.length - 1) continue;
    let j = i + 1;
    while (j < days.length && byDay.get(days[j])[id] && isOut(byDay.get(days[j])[id].desc)) j++;
    const last = (day(days[j - 1]) - day(a)) / DAY;
    const back = j < days.length ? (last + (day(days[j]) - day(a)) / DAY) / 2 : null;
    const updated = new Date(v.date);
    const said = saidOn(v.desc, updated);
    const stated = statedDays(v.desc, said);
    rows.push({
      id, desc: v.desc, updated, today: day(a), since: new Date(seen),
      sofar: Math.round((day(a) - seen) / DAY),
      left: stated == null ? null : Math.round((said.getTime() + stated * DAY - day(a)) / DAY),
      last, back, was: v.gamesOut / GAMES_PER_DAY,
    });
  }
});

/** One row a player: the first, so nobody counts twice for one long absence. */
const firsts = (rs) => { const s = new Set(); return rs.filter((r) => !s.has(r.id) && s.add(r.id)); };
/** Share still out after `t` days. */
function survival(rs) {
  const ev = rs.map((r) => (r.back == null ? [r.last + 0.01, false] : [r.back, true])).sort((a, b) => a[0] - b[0]);
  let s = 1;
  return ev.map(([t, came], i) => { if (came) s *= 1 - 1 / (ev.length - i); return [t, s]; });
}
const median = (rs) => survival(rs).find(([, s]) => s <= 0.5 + 1e-9)?.[0] ?? null;
const stillOut = (rs, t) => +((survival(rs).filter(([x]) => x <= t).at(-1)?.[1] ?? 1).toFixed(2));

const BANDS = [3, 10, 24, Infinity];
/** Where the median has not been reached, the last day more than half are known to be out. */
const HORIZON = 28;
const band = (k) => (r) => r.left == null && r.sofar <= BANDS[k] && r.sofar > (BANDS[k - 1] ?? -1);
const near = (r) => r.left != null && r.left <= 10;
const fit = (rs) => ({
  statedFloor: Math.round(median(firsts(rs.filter(near))) ?? HORIZON),
  noTimeline: BANDS.map((to, k) => ({ to: to === Infinity ? 999 : to, more: Math.min(HORIZON, Math.round(median(firsts(rs.filter(band(k)))) ?? HORIZON)) })),
});

const ids = [...new Set(rows.map((r) => r.id))].sort();
const half = (r) => ids.indexOf(r.id) % 2;
const cals = [0, 1].map((h) => fit(rows.filter((r) => half(r) !== h)));
/** Days wrong. A player still out can only have been called back too soon. */
const miss = (r, guess) => (r.back == null ? Math.max(0, r.last - guess) : Math.abs(r.back - guess));
const score = (rs, guess) => +((rs.reduce((t, r) => t + miss(r, guess(r)), 0) / rs.length) * GAMES_PER_DAY).toFixed(2);
const held = (r) => daysLeft({ ...r, cal: cals[half(r)] }).days;

const cal = fit(rows);
const near1 = firsts(rows.filter(near));
const out = {
  source: "This repo's in-season pulls of the Basketball-Reference injury report, from git",
  from: days[0], through: days.at(-1), pulls: days.length, players: ids.length,
  ...cal,
  evidence: {
    statedFloor: { players: near1.length, returned: near1.filter((r) => r.back != null).length, median: median(near1) },
    noTimeline: BANDS.map((to, k) => {
      const f = firsts(rows.filter(band(k)));
      return { to: to === Infinity ? 999 : to, players: f.length, returned: f.filter((r) => r.back != null).length, median: median(f), stillOutAt14: stillOut(f, 14), stillOutAt28: stillOut(f, 28) };
    }),
  },
  heldOut: {
    unit: "games a player's absence was wrong by, over every day he was listed out",
    rows: rows.length,
    before: score(rows, (r) => r.was),
    after: score(rows, held),
    saidHealthyBefore: rows.filter((r) => r.was === 0).length,
    saidHealthyAfter: rows.filter((r) => Math.round(held(r) * GAMES_PER_DAY) === 0).length,
  },
};
writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 1));
console.log("halves:", JSON.stringify(cals));
