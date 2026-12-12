// How much should a player's first few weeks of a season move his value?
//
// Measured on past seasons, not assumed. For each of five completed seasons
// (2021-22 → 2025-26) and four points in each (13, 27, 42 and 75 days after
// opening night: about 8 to 39 games), take:
//
//   prior   the value model's own multi-year BPM (league.ts multiYearBpm:
//           the three seasons before, weighted 0.45/0.35/0.2, minutes-
//           confident, clipped, shrunk) — exactly what the board would have
//           carried into that season
//   early   his BPM and minutes to that date, from a Wayback Machine snapshot
//           of Basketball-Reference's season-to-date advanced page
//   rest    his BPM over the rest of that season, backed out of the final
//           page: (bpm_full·mp_full − bpm_early·mp_early) / mp_rest
//
// and fit the one number a blend needs: M, the minutes of this season's play
// the prior is worth. pred = (prior·M + early·mp) / (M + mp). M = ∞ ignores
// the season; M = 0 believes it outright. The fit minimizes rest-of-season
// error weighted by rest-of-season minutes (a BPM over more minutes is less
// noisy), and the output reports the error at M = ∞ beside it so the gain
// is on the record, not just the weight.
//
// Rookies are fitted apart. The board's rookie projections were not archived,
// so their prior here is what draft slot alone said: a + b·ln(pick), fitted on
// the rookie seasons of the other four classes. The board's projection also
// reads college production, so its prior is somewhat better than this one and
// the fitted rookie M is, if anything, low. The board uses ROOKIE_PRIOR_MINUTES,
// set between the fit and the veterans' M for that reason; the output reports
// the error at all three.
//
// Two more things are fitted on the same samples (Dec 11, 2026), each scored
// on a season it was not fitted on:
//
//   the age curve     The prior is three past seasons, and a player is not the
//                     age he was in them. Over the rest of a season the young
//                     beat that read and the old fall short of it: a line in
//                     age, flat below 22 and above 34, centered so it adds
//                     nothing league-wide. It goes on the prior before the
//                     blend.
//   the start weights One M for everyone treats a hot start and a cold one
//                     alike. They are not alike: a player ahead of his read
//                     mostly stays ahead, and one behind it mostly comes
//                     back. M is a ramp in (early − prior): `atRead` when he
//                     is playing to his read, down to `hot` once he is
//                     `saturatesAt` BPM above it, up to `cold` once he is that
//                     far below. cold / atRead is held under e, which keeps
//                     the blend monotone: playing worse never raises a rating.
//
// Neither is fitted for rookies; a rookie's prior is a projection of his
// rookie year, and he keeps one weight.
//
//   node scripts/calibrate-early-season.mjs
//
// Pages are cached in $TMPDIR/apron-bref-cache, so a re-run is offline. The
// Wayback Machine refused this runtime's fetch on Dec 11, 2026 (429 on every
// try) while answering curl, so its pages are pulled with curl.
// Output: src/early-season-calibration.json

import { load } from "cheerio";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { localToday } from "./today.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "..", "src", "early-season-calibration.json");
const CACHE = join(tmpdir(), "apron-bref-cache");
mkdirSync(CACHE, { recursive: true });
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Season (bref's end-year) → opening night.
const OPENERS = { 2022: "2021-10-19", 2023: "2022-10-18", 2024: "2023-10-24", 2025: "2024-10-22", 2026: "2025-10-21" };
// Days after opening night to read the season-to-date page. 13 days is where
// 2026-27 stands on Nov 2.
const CUTOFF_DAYS = [13, 27, 42, 75];
// What the board uses for a rookie. The fit on draft slot alone says 525; the
// veterans' M is 1,025. The error is nearly flat from 400 to 750, and the
// board's rookie projection is a better prior than slot alone, so its M sits
// above the fit. 750 keeps about two thirds of the gain. Chosen Nov 20, 2026.
const ROOKIE_PRIOR_MINUTES = 750;

const advUrl = (s) => `https://www.basketball-reference.com/leagues/NBA_${s}_advanced.html`;

async function cached(key, fetcher) {
  const f = join(CACHE, key.replace(/[^\w.-]/g, "_"));
  if (existsSync(f)) return readFileSync(f, "utf8");
  const body = await fetcher();
  writeFileSync(f, body);
  return body;
}

/** A Wayback Machine page, by curl. A capture is stored compressed, so curl
 * is told to decompress it, and a page without what was asked for is not kept. */
async function getArchived(url, pause, mustHave) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const body = execFileSync("curl", ["-s", "-f", "-L", "--compressed", "--max-time", "90", "-A", UA, url], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      if (body.includes(mustHave)) { await sleep(pause); return body; }
    } catch { /* a refusal or a timeout: wait and try again */ }
    await sleep(20000 * (attempt + 1));
  }
  throw new Error(`gave up on ${url}`);
}

async function get(url, pause) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.ok) {
      await sleep(pause);
      return await res.text();
    }
    if (res.status === 429 || res.status >= 500) { await sleep(5000 * (attempt + 1)); continue; }
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  throw new Error(`gave up on ${url}`);
}

/** id → { bpm, mp, g } from an advanced page; movers keep their most-minutes
 * (season-total) row, as scrape-stats.mjs does. */
function parse(html) {
  const $ = load(html.replace(/<!--/g, "").replace(/-->/g, ""));
  const $t = $("table#advanced, table#advanced_stats").first();
  const out = new Map();
  $t.find("tbody tr").each((_, tr) => {
    const $tr = $(tr);
    if ($tr.hasClass("thead")) return;
    const href = $tr.find('[data-stat="name_display"], [data-stat="player"]').first().find("a").attr("href") || "";
    const id = (href.match(/\/players\/\w\/([^.]+)\.html/) || [])[1];
    if (!id) return;
    const n = (s) => Number($tr.find(`[data-stat="${s}"]`).first().text().trim() || NaN);
    const row = { bpm: n("bpm"), mp: n("mp"), g: n("g") || n("games"), age: n("age") };
    if (!Number.isFinite(row.mp)) return;
    const prev = out.get(id);
    if (!prev || row.mp > prev.mp) out.set(id, row);
  });
  if (out.size < 300) throw new Error(`only ${out.size} players parsed`);
  return out;
}

async function finalPage(season) {
  return parse(await cached(`final-${season}.html`, () => get(advUrl(season), 3500)));
}

async function snapshot(season, days) {
  const target = new Date(new Date(OPENERS[season]).getTime() + days * 864e5);
  const ymd = target.toISOString().slice(0, 10).replace(/-/g, "");
  const list = JSON.parse(
    await cached(`cdx-${season}.json`, () =>
      getArchived(
        `http://web.archive.org/cdx/search/cdx?url=basketball-reference.com/leagues/NBA_${season}_advanced.html` +
          `&from=${season - 1}1015&to=${season}0420&output=json&fl=timestamp&filter=statuscode:200`,
        3000,
        "timestamp",
      ),
    ),
  ).slice(1).map((r) => r[0]);
  // The snapshot nearest the target day.
  const ts = list.sort((a, b) => Math.abs(Number(a.slice(0, 8)) - Number(ymd)) - Math.abs(Number(b.slice(0, 8)) - Number(ymd)))[0];
  const html = await cached(`snap-${season}-${ts}.html`, () =>
    getArchived(`https://web.archive.org/web/${ts}id_/https://www.basketball-reference.com/leagues/NBA_${season}_advanced.html`, 5000, 'data-stat="bpm"'),
  );
  return { ts, rows: parse(html) };
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** league.ts multiYearBpm, on the three seasons before `season`. */
function prior(id, pages) {
  const ws = [0.45, 0.35, 0.2];
  let num = 0, den = 0, total = 0;
  pages.forEach((p, k) => {
    const r = p.get(id);
    if (!r || !Number.isFinite(r.bpm)) return;
    const conf = clamp(r.mp / 1400, 0, 1);
    num += clamp(r.bpm, -12, 15) * ws[k] * conf;
    den += ws[k] * conf;
    total += r.mp;
  });
  if (den <= 0) return null;
  return { bpm: (num / den) * (total / (total + 350)), mp: total };
}

const finals = {};
for (const s of [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]) {
  finals[s] = await finalPage(s);
  console.log(`  NBA_${s} final: ${finals[s].size} players`);
}

/** id → overall pick, from a draft page. */
async function draftPage(year) {
  const html = await cached(`draft-${year}.html`, () => get(`https://www.basketball-reference.com/draft/NBA_${year}.html`, 3500));
  const $ = load(html.replace(/<!--/g, "").replace(/-->/g, ""));
  const out = new Map();
  $("table#stats tbody tr").each((_, tr) => {
    const $tr = $(tr);
    const pick = Number($tr.find('[data-stat="pick_overall"]').first().text().trim());
    const href = $tr.find('[data-stat="player"] a').first().attr("href") || "";
    const id = (href.match(/\/players\/\w\/([^.]+)\.html/) || [])[1];
    if (id && pick > 0) out.set(id, pick);
  });
  if (out.size < 40) throw new Error(`draft ${year}: only ${out.size} picks parsed`);
  return out;
}
const drafts = {};
for (const y of [2019, 2020, 2021, 2022, 2023, 2024, 2025]) {
  drafts[y] = await draftPage(y);
  console.log(`  ${y} draft: ${drafts[y].size} picks`);
}
/** A rookie in `season`: drafted in one of the three drafts before it, with
 * no NBA row in the three seasons before. Returns his pick. */
function rookiePick(id, season, priorPages) {
  if (priorPages.some((p) => p.has(id))) return null;
  for (const y of [season - 1, season - 2, season - 3]) if (drafts[y]?.has(id)) return drafts[y].get(id);
  return null;
}

const samples = []; // { season, days, games, prior, early, mpEarly, rest, mpRest }
const rookieSamples = []; // the same, with `pick` and no prior yet
const cutoffs = [];
for (const season of Object.keys(OPENERS).map(Number)) {
  const priorPages = [finals[season - 1], finals[season - 2], finals[season - 3]];
  for (const days of CUTOFF_DAYS) {
    const { ts, rows } = await snapshot(season, days);
    const games = Math.max(...[...rows.values()].map((r) => r.g || 0));
    let n = 0;
    for (const [id, e] of rows) {
      const f = finals[season].get(id);
      const p = prior(id, priorPages);
      if (!f || !Number.isFinite(e.bpm) || !Number.isFinite(f.bpm)) continue;
      const mpRest = f.mp - e.mp;
      if (mpRest < 200 || e.mp <= 0) continue;
      const rest = (f.bpm * f.mp - e.bpm * e.mp) / mpRest;
      if (!p) {
        const pick = rookiePick(id, season, priorPages);
        if (pick) rookieSamples.push({ id, season, days, games, pick, early: clamp(e.bpm, -12, 15), mpEarly: e.mp, rest, mpRest });
        continue;
      }
      samples.push({ season, days, games, prior: p.bpm, early: clamp(e.bpm, -12, 15), mpEarly: e.mp, rest, mpRest, age: e.age });
      n++;
    }
    cutoffs.push({ season, days, snapshot: ts.slice(0, 8), games, players: n });
    console.log(`  ${season} +${days}d (${ts.slice(0, 8)}, ~${games} games): ${n} players`);
  }
}

/** Minutes-weighted RMSE of the rest of the season at prior weight M. */
function rmse(rows, M) {
  let se = 0, w = 0;
  for (const r of rows) {
    const pred = M === Infinity ? r.prior : (r.prior * M + r.early * r.mpEarly) / (M + r.mpEarly);
    se += r.mpRest * (pred - r.rest) ** 2;
    w += r.mpRest;
  }
  return Math.sqrt(se / w);
}
const GRID = [];
for (let m = 0; m <= 6000; m += 25) GRID.push(m);
for (let m = 6500; m <= 40000; m += 500) GRID.push(m);
function fit(rows) {
  let best = { M: 0, rmse: Infinity };
  for (const M of GRID) {
    const e = rmse(rows, M);
    if (e < best.rmse) best = { M, rmse: e };
  }
  return { M: best.M, rmse: +best.rmse.toFixed(4), priorOnly: +rmse(rows, Infinity).toFixed(4), seasonOnly: +rmse(rows, 0).toFixed(4), n: rows.length };
}

const pooled = fit(samples);
const byCutoff = CUTOFF_DAYS.map((days) => {
  const rows = samples.filter((r) => r.days === days);
  const games = Math.round(rows.reduce((s, r) => s + r.games, 0) / rows.length);
  return { days, games, ...fit(rows), atPooledM: +rmse(rows, pooled.M).toFixed(4) };
});
const bySeason = Object.keys(OPENERS).map(Number).map((season) => ({ season, ...fit(samples.filter((r) => r.season === season)) }));

// Leave-one-season-out: fit M on four seasons, score the fifth. The honest
// number for "does this help on a season it hasn't seen".
const loso = bySeason.map(({ season }) => {
  const train = samples.filter((r) => r.season !== season);
  const test = samples.filter((r) => r.season === season);
  const M = fit(train).M;
  return { season, M, rmse: +rmse(test, M).toFixed(4), priorOnly: +rmse(test, Infinity).toFixed(4) };
});

// Does the prior itself need rescaling? Minutes-weighted slope of rest on prior.
let sx = 0, sy = 0, sxx = 0, sxy = 0, sw = 0;
for (const r of samples) { sw += r.mpRest; sx += r.mpRest * r.prior; sy += r.mpRest * r.rest; sxx += r.mpRest * r.prior ** 2; sxy += r.mpRest * r.prior * r.rest; }
const priorSlope = (sxy - (sx * sy) / sw) / (sxx - (sx * sx) / sw);

/* ---- The age curve and the start weights ---- */
const SEASONS = Object.keys(OPENERS).map(Number);
const aged = samples.filter((r) => Number.isFinite(r.age));
const weight = (rows) => rows.reduce((s, r) => s + r.mpRest, 0);
const AGE_FLAT_BELOW = 22, AGE_FLAT_ABOVE = 34;

/** The minutes-weighted line of (rest − prior) on age, flat outside the two
 * ages, and centered: it is zero at the minutes-weighted mean age, so the
 * league's ratings sum to what they did. */
function fitAgeLine(rows) {
  let w = 0, x = 0, y = 0, xx = 0, xy = 0;
  for (const r of rows) {
    const a = clamp(r.age, AGE_FLAT_BELOW, AGE_FLAT_ABOVE), d = r.rest - r.prior;
    w += r.mpRest; x += r.mpRest * a; y += r.mpRest * d; xx += r.mpRest * a * a; xy += r.mpRest * a * d;
  }
  const slope = (xy - (x * y) / w) / (xx - (x * x) / w), zeroAt = x / w;
  return { slope, zeroAt, at: (age) => slope * (clamp(age, AGE_FLAT_BELOW, AGE_FLAT_ABOVE) - zeroAt) };
}
/** M for a player `gap` BPM from his read. */
const ramp = ({ atRead, hot, cold, saturatesAt }) => (gap) =>
  gap >= 0
    ? atRead * Math.pow(hot / atRead, Math.min(gap, saturatesAt) / saturatesAt)
    : atRead * Math.pow(cold / atRead, Math.min(-gap, saturatesAt) / saturatesAt);
/** Squared error, minutes-weighted, with an age curve on the prior and M from `Mof(gap)`. */
function sseWith(rows, curve, Mof) {
  let e = 0;
  for (const r of rows) {
    const p = r.prior + curve(r.age), M = Mof(r.early - p);
    e += r.mpRest * ((p * M + r.early * r.mpEarly) / (M + r.mpEarly) - r.rest) ** 2;
  }
  return e;
}
const noCurve = () => 0;
function bestOneWeight(rows, curve) {
  let best = { e: Infinity, M: 0 };
  for (const M of GRID) { if (M < 100) continue; const e = sseWith(rows, curve, () => M); if (e < best.e) best = { e, M }; }
  return best.M;
}
// The ramp is not allowed to saturate inside 1 BPM. The fit would take a
// steeper one, but at a few hundred minutes a point of BPM is a game or two,
// and a player near his read should not be thrown from one weight to the
// other by them.
const RAMP_GRID = [];
for (const atRead of [900, 1000, 1100, 1200, 1300, 1400])
  for (const hot of [400, 500, 600, 700, 800, 900])
    for (const cold of [1500, 2000, 2500, 3000, 3500, 4000])
      for (const saturatesAt of [1, 1.5, 2, 3, 4])
        if (cold / atRead < Math.E && hot < atRead) RAMP_GRID.push({ atRead, hot, cold, saturatesAt });
function bestRamp(rows, curve) {
  let best = { e: Infinity };
  for (const g of RAMP_GRID) { const e = sseWith(rows, curve, ramp(g)); if (e < best.e) best = { e, ...g }; }
  const { e, ...shape } = best;
  return shape;
}
const err = (rows, curve, Mof) => +Math.sqrt(sseWith(rows, curve, Mof) / weight(rows)).toFixed(4);

// Each season scored by a curve and weights fitted on the other four.
const heldOut = { oneWeight: 0, withCurve: 0, withCurveAndWeights: 0 };
const ageBySeason = SEASONS.map((season) => {
  const train = aged.filter((r) => r.season !== season), test = aged.filter((r) => r.season === season);
  const M0 = bestOneWeight(train, noCurve), line = fitAgeLine(train), M1 = bestOneWeight(train, line.at), shape = bestRamp(train, line.at);
  heldOut.oneWeight += sseWith(test, noCurve, () => M0);
  heldOut.withCurve += sseWith(test, line.at, () => M1);
  heldOut.withCurveAndWeights += sseWith(test, line.at, ramp(shape));
  return {
    season,
    oneWeight: err(test, noCurve, () => M0),
    withCurve: err(test, line.at, () => M1),
    withCurveAndWeights: err(test, line.at, ramp(shape)),
    slopePerYear: +line.slope.toFixed(4),
    ...shape,
  };
});
for (const k of Object.keys(heldOut)) heldOut[k] = +Math.sqrt(heldOut[k] / weight(aged)).toFixed(4);

const ageLine = fitAgeLine(aged);
const allMean = aged.reduce((s, r) => s + r.mpRest * (r.rest - r.prior), 0) / weight(aged);
const ageCurve = {
  note: "Added to the three-season prior before the blend: slopePerYear × (age − zeroAt), with age held to flatBelow..flatAbove. Age is Basketball-Reference's season age (on Feb 1). byAge is what the rest of each season did against the prior, minutes-weighted and centered, for the record.",
  slopePerYear: +ageLine.slope.toFixed(4),
  zeroAt: +ageLine.zeroAt.toFixed(2),
  flatBelow: AGE_FLAT_BELOW,
  flatAbove: AGE_FLAT_ABOVE,
  n: aged.length,
  heldOut: { oneWeight: heldOut.oneWeight, withCurve: heldOut.withCurve },
  byAge: [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36].map((age) => {
    const rows = aged.filter((r) => (age === 20 ? r.age <= 20 : age === 36 ? r.age >= 36 : r.age === age));
    return { age: age === 20 ? "20 and under" : age === 36 ? "36 and over" : String(age), n: rows.length, restAgainstPrior: +(rows.reduce((s, r) => s + r.mpRest * (r.rest - r.prior), 0) / weight(rows) - allMean).toFixed(2) };
  }),
};
const shape = bestRamp(aged, ageLine.at);
const startWeights = {
  note: "M by how far a player's season is from his read (early − prior, with the age curve on the prior): atRead at zero, hot at saturatesAt BPM or more above, cold at that far or more below, geometric in between. cold / atRead is held under e so the blend stays monotone.",
  ...shape,
  oneWeightWithCurve: bestOneWeight(aged, ageLine.at),
  heldOut: { withCurve: heldOut.withCurve, withCurveAndWeights: heldOut.withCurveAndWeights },
};

/* ---- Rookies ---- */
// What draft slot said about a rookie season, from the other classes: a
// minutes-weighted line of full-season BPM on ln(pick), rookies with 200+
// minutes.
function slotCurve(exceptSeason) {
  let w = 0, x = 0, y = 0, xx = 0, xy = 0, n = 0;
  for (const season of Object.keys(OPENERS).map(Number)) {
    if (season === exceptSeason) continue;
    const priorPages = [finals[season - 1], finals[season - 2], finals[season - 3]];
    for (const [id, f] of finals[season]) {
      const pick = rookiePick(id, season, priorPages);
      if (!pick || !Number.isFinite(f.bpm) || f.mp < 200) continue;
      const lx = Math.log(pick), b = clamp(f.bpm, -12, 15);
      w += f.mp; x += f.mp * lx; y += f.mp * b; xx += f.mp * lx * lx; xy += f.mp * lx * b; n++;
    }
  }
  const slope = (xy - (x * y) / w) / (xx - (x * x) / w);
  return { intercept: +(y / w - slope * (x / w)).toFixed(3), slope: +slope.toFixed(3), n };
}
const curves = Object.fromEntries(Object.keys(OPENERS).map((s) => [s, slotCurve(Number(s))]));
for (const r of rookieSamples) r.prior = curves[r.season].intercept + curves[r.season].slope * Math.log(r.pick);
const rookiePooled = fit(rookieSamples);
const rookies = {
  note: "Prior is draft slot alone (a + b·ln(pick), fitted on the other four classes). The board's projection also reads college production, so its prior is somewhat better and this M is, if anything, low.",
  players: new Set(rookieSamples.map((r) => `${r.season}:${r.id}`)).size,
  // The weight the board uses, and the error at it. `pooled.M` is the fit.
  priorMinutes: ROOKIE_PRIOR_MINUTES,
  atPriorMinutes: +rmse(rookieSamples, ROOKIE_PRIOR_MINUTES).toFixed(4),
  pooled: rookiePooled,
  atVeteranM: +rmse(rookieSamples, pooled.M).toFixed(4),
  // The error is flat near its low point; this is how flat.
  curve: [250, 400, 525, 650, 750, 875, 1025, 1500].map((M) => ({ M, rmse: +rmse(rookieSamples, M).toFixed(4) })),
  byCutoff: CUTOFF_DAYS.map((days) => {
    const rows = rookieSamples.filter((r) => r.days === days);
    return { days, ...fit(rows), atVeteranM: +rmse(rows, pooled.M).toFixed(4), atRookieM: +rmse(rows, rookiePooled.M).toFixed(4) };
  }),
  leaveOneSeasonOut: Object.keys(OPENERS).map(Number).map((season) => {
    const test = rookieSamples.filter((r) => r.season === season);
    const M = fit(rookieSamples.filter((r) => r.season !== season)).M;
    return {
      season, M, n: test.length, rmse: +rmse(test, M).toFixed(4),
      atPriorMinutes: +rmse(test, ROOKIE_PRIOR_MINUTES).toFixed(4),
      atVeteranM: +rmse(test, pooled.M).toFixed(4),
      priorOnly: +rmse(test, Infinity).toFixed(4),
    };
  }),
  slotCurve: slotCurve(null),
};

const result = {
  source: "Basketball-Reference advanced pages: final (bref) and season-to-date (Wayback Machine snapshots)",
  asOf: localToday(),
  seasons: Object.keys(OPENERS).map((s) => `${Number(s) - 1}-${String(Number(s) % 100).padStart(2, "0")}`),
  method: "pred = (prior·M + early·mp) / (M + mp); M minimizes rest-of-season BPM error weighted by rest-of-season minutes",
  priorMinutes: pooled.M,
  pooled,
  byCutoff,
  bySeason,
  leaveOneSeasonOut: loso,
  priorSlope: +priorSlope.toFixed(3),
  ageCurve,
  startWeights,
  heldOutBySeason: ageBySeason,
  rookies,
  cutoffs,
};
writeFileSync(OUT, JSON.stringify(result, null, 2) + "\n");
console.log(`\nM (prior worth this many minutes): ${pooled.M}`);
console.log(`pooled RMSE: prior only ${pooled.priorOnly} → blended ${pooled.rmse} (season only ${pooled.seasonOnly}), n=${pooled.n}`);
for (const c of byCutoff) console.log(`  ~${String(c.games).padStart(2)} games: best M ${c.M}, prior-only ${c.priorOnly} → at pooled M ${c.atPooledM} (own best ${c.rmse}), n=${c.n}`);
for (const s of bySeason) console.log(`  ${s.season}: best M ${s.M}`);
for (const l of loso) console.log(`  LOSO ${l.season}: M ${l.M}, prior-only ${l.priorOnly} → ${l.rmse}`);
console.log(`  slope of rest-of-season BPM on the prior: ${priorSlope.toFixed(3)}`);
console.log(`\nAge curve: ${ageCurve.slopePerYear} BPM a year, zero at ${ageCurve.zeroAt}, flat below ${AGE_FLAT_BELOW} and above ${AGE_FLAT_ABOVE}`);
console.log(`  by age: ${ageCurve.byAge.map((a) => `${a.age}: ${a.restAgainstPrior}`).join(", ")}`);
console.log(`Start weights: ${startWeights.atRead} at the read, ${startWeights.hot} when ${startWeights.saturatesAt}+ above, ${startWeights.cold} when that far below (one weight with the curve: ${startWeights.oneWeightWithCurve})`);
console.log(`  held out: one weight ${heldOut.oneWeight} → with the age curve ${heldOut.withCurve} → and the start weights ${heldOut.withCurveAndWeights}`);
for (const s of ageBySeason) console.log(`  ${s.season}: ${s.oneWeight} → ${s.withCurve} → ${s.withCurveAndWeights}  (slope ${s.slopePerYear}; ${s.atRead}/${s.hot}/${s.cold} at ${s.saturatesAt})`);
console.log(`\nRookies (${rookies.players} rookie seasons, n=${rookiePooled.n}): fit M ${rookiePooled.M}, board uses ${ROOKIE_PRIOR_MINUTES}`);
console.log(`  RMSE: slot only ${rookiePooled.priorOnly} → at veterans' M ${rookies.atVeteranM} → at ${ROOKIE_PRIOR_MINUTES} ${rookies.atPriorMinutes} → at the fit ${rookiePooled.rmse} (season only ${rookiePooled.seasonOnly})`);
for (const c of rookies.byCutoff) console.log(`  +${c.days}d: best M ${c.M}, slot only ${c.priorOnly}, veterans' M ${c.atVeteranM}, rookie M ${c.atRookieM}, n=${c.n}`);
for (const l of rookies.leaveOneSeasonOut) console.log(`  LOSO ${l.season}: slot only ${l.priorOnly}, veterans' M ${l.atVeteranM}, at ${ROOKIE_PRIOR_MINUTES} ${l.atPriorMinutes}, at its own fit (M ${l.M}) ${l.rmse} (n=${l.n})`);
console.log(`  curve: ${rookies.curve.map((c) => `${c.M}: ${c.rmse}`).join(", ")}`);
console.log(`  slot curve: ${rookies.slotCurve.intercept} + ${rookies.slotCurve.slope}·ln(pick)`);
console.log(`Wrote ${OUT}`);
