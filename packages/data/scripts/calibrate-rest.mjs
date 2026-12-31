// What playing the night before costs a team, in points, measured on five
// completed seasons and scored on each one by a fit to the other four.
//
//   margin = (rHome − rAway) + hca + b2b · (awayPlayedLastNight − homePlayedLastNight)
//
// Ratings are each season's schedule-adjusted net ratings; home court is
// fitted beside the rest term, because road teams are on a back-to-back more
// often than home teams and some of what looked like home court is that.
//
//   node scripts/calibrate-rest.mjs            # 2021-22 through 2025-26
//
// Pages are cached outside the repo ($TMPDIR/apron-bref-games), so a re-run
// is free. Output: src/rest-calibration.json

import { load } from "cheerio";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "..", "src", "rest-calibration.json");
const CACHE = join(tmpdir(), "apron-bref-games");
mkdirSync(CACHE, { recursive: true });
const SEASONS = [2022, 2023, 2024, 2025, 2026];
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36";

async function doc(name) {
  const file = join(CACHE, name);
  if (!existsSync(file)) {
    await new Promise((r) => setTimeout(r, 3500));
    const res = await fetch(`https://www.basketball-reference.com/leagues/${name}`, { headers: { "User-Agent": UA } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${name}`);
    writeFileSync(file, await res.text());
  }
  return load(readFileSync(file, "utf8").replace(/<!--/g, "").replace(/-->/g, ""));
}

const day = (iso) => Date.parse(iso) / 864e5;
const seasons = [];
for (const s of SEASONS) {
  const $r = await doc(`NBA_${s}_ratings.html`);
  const rating = {};
  $r("#ratings tbody tr").each((_, tr) => {
    const code = ($r(tr).find('[data-stat="team_name"] a').attr("href") ?? "").match(/\/teams\/([A-Z]{3})\//)?.[1];
    if (code) rating[code] = Number($r(tr).find('[data-stat="net_rtg_adj"]').text().trim());
  });
  const all = [];
  for (const m of ["october", "november", "december", "january", "february", "march", "april"]) {
    const $ = await doc(`NBA_${s}_games-${m}.html`);
    if (!$) continue;
    $("#schedule tbody tr").each((_, tr) => {
      const $tr = $(tr);
      const iso = ($tr.find('[data-stat="date_game"]').attr("csk") ?? "").replace(/^(\d{4})(\d\d)(\d\d).*/, "$1-$2-$3");
      const a = ($tr.find('[data-stat="visitor_team_name"]').attr("csk") ?? "").split(".")[0];
      const h = ($tr.find('[data-stat="home_team_name"]').attr("csk") ?? "").split(".")[0];
      const ap = Number($tr.find('[data-stat="visitor_pts"]').text().trim());
      const hp = Number($tr.find('[data-stat="home_pts"]').text().trim());
      const notes = $tr.find('[data-stat="game_remarks"]').text().trim();
      if (iso && a && h && ap > 0 && hp > 0) all.push({ d: day(iso), a, h, margin: hp - ap, neutral: /neutral|cup|tournament|mexico|paris|london|berlin/i.test(notes) });
    });
  }
  // The regular season is each team's first 82, the Cup final (a team's 83rd)
  // aside. It still counts as having played that night.
  const last = {}, n = {}, rows = [];
  for (const g of all) {
    const b2b = (t) => (last[t] === g.d - 1 ? 1 : 0);
    const row = { ...g, hB: b2b(g.h), aB: b2b(g.a), edge: rating[g.h] - rating[g.a] };
    last[g.h] = last[g.a] = g.d;
    if ((n[g.h] ?? 0) >= 82 && (n[g.a] ?? 0) >= 82) continue;
    n[g.h] = (n[g.h] ?? 0) + 1;
    n[g.a] = (n[g.a] ?? 0) + 1;
    rows.push(row);
  }
  if (Object.keys(rating).length !== 30 || rows.length < 1225 || rows.length > 1235) throw new Error(`${s}: ${rows.length} games, ${Object.keys(rating).length} ratings`);
  seasons.push({ s, rows });
}

// Φ by the Abramowitz–Stegun 7.1.26 erf, the same one lib/seasonSim.ts uses.
const phi = (z) => {
  const t = 1 / (1 + 0.3275911 * Math.abs(z / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
};
/** Least squares of (margin − edge) on the columns `cols` returns. */
function ols(rows, cols) {
  const X = rows.map(cols), y = rows.map((g) => g.margin - g.edge), k = X[0].length;
  const A = Array.from({ length: k }, (_, i) => [...Array.from({ length: k }, (_, j) => X.reduce((s, x) => s + x[i] * x[j], 0)), ...Array.from({ length: k }, (_, j) => +(i === j)), X.reduce((s, x, r) => s + x[i] * y[r], 0)]);
  for (let i = 0; i < k; i++) {
    const p = A[i][i];
    A[i] = A[i].map((v) => v / p);
    for (let j = 0; j < k; j++) if (j !== i) { const f = A[j][i]; A[j] = A[j].map((v, c) => v - f * A[i][c]); }
  }
  const beta = A.map((r) => r[2 * k]);
  const resid = X.map((x, r) => y[r] - x.reduce((s, v, i) => s + v * beta[i], 0));
  const s2 = resid.reduce((s, e) => s + e * e, 0) / (rows.length - k);
  return { beta, se: A.map((r, i) => Math.sqrt(s2 * r[k + i])), sd: Math.sqrt(s2) };
}
const home = (g) => (g.neutral ? 0 : 1);
const MODELS = {
  none: (g) => [home(g)],
  oneNumber: (g) => [home(g), g.aB - g.hB],
  homeAndRoad: (g) => [home(g), g.aB, -g.hB],
};
function score(rows, cols, fit) {
  let se = 0, brier = 0, right = 0;
  for (const g of rows) {
    const m = g.edge + cols(g).reduce((s, v, i) => s + v * fit.beta[i], 0);
    const p = phi(m / fit.sd), won = g.margin > 0 ? 1 : 0;
    se += (g.margin - m) ** 2; brier += (p - won) ** 2; right += +(p > 0.5 === !!won);
  }
  return { se, brier, right, n: rows.length };
}
const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const everything = seasons.flatMap((x) => x.rows);
const heldOut = {}, bySeason = [];
for (const [name, cols] of Object.entries(MODELS)) {
  const t = { se: 0, brier: 0, right: 0, n: 0, uneven: { se: 0, brier: 0, right: 0, n: 0 } };
  for (const { s, rows } of seasons) {
    const fit = ols(seasons.filter((x) => x.s !== s).flatMap((x) => x.rows), cols);
    const r = score(rows, cols, fit), u = score(rows.filter((g) => g.aB !== g.hB), cols, fit);
    for (const k of ["se", "brier", "right", "n"]) { t[k] += r[k]; t.uneven[k] += u[k]; }
    if (name === "oneNumber") bySeason.push({ season: `${s - 1}-${String(s % 100).padStart(2, "0")}`, points: round(ols(rows, cols).beta[1], 2), brier: round(r.brier / r.n, 5), brierWithout: round(score(rows, MODELS.none, ols(seasons.filter((x) => x.s !== s).flatMap((x) => x.rows), MODELS.none)).brier / r.n, 5) });
  }
  const f = (x) => ({ games: x.n, rmse: round(Math.sqrt(x.se / x.n), 3), brier: round(x.brier / x.n, 5), picked: round(x.right / x.n, 4) });
  heldOut[name] = { all: f(t), oneTeamTired: f(t.uneven) };
}
const one = ols(everything, MODELS.oneNumber), two = ols(everything, MODELS.homeAndRoad), zero = ols(everything, MODELS.none);
const out = {
  source: `Basketball-Reference, ${everything.length} regular-season games, ${SEASONS[0] - 1}-${SEASONS[0] % 100} through ${SEASONS.at(-1) - 1}-${SEASONS.at(-1) % 100}, schedule-adjusted net ratings`,
  games: everything.length,
  backToBack: round(one.beta[1], 2),
  standardError: round(one.se[1], 2),
  hca: round(one.beta[0], 2),
  hcaWithoutRest: round(zero.beta[0], 2),
  homeTeamTired: round(two.beta[2], 2),
  roadTeamTired: round(two.beta[1], 2),
  share: { home: round(everything.reduce((s, g) => s + g.hB, 0) / everything.length), road: round(everything.reduce((s, g) => s + g.aB, 0) / everything.length) },
  bySeason,
  heldOut,
  note: "Held out: each season is scored by a fit to the other four. oneTeamTired is the games where exactly one side played the night before.",
};
writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 1));
