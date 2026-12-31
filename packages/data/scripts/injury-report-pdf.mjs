// Fetch the NBA's injury report for a day, keeping every one pulled.
//
// The league posts a new PDF through the day and leaves the old ones up. The
// evening report has the East's games settled and the late one the West's, so
// a day is both, the later one winning. The cache is outside the repo, in
// $TMPDIR/apron-injury-reports. Reading a PDF needs poppler's `pdftotext`
// (`brew install poppler`).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchRetry } from "./retry-fetch.mjs";
import { parseInjuryReport } from "./parse-injury-report.mjs";

const CACHE = process.env.INJURY_REPORT_CACHE_DIR ?? join(tmpdir(), "apron-injury-reports");
mkdirSync(CACHE, { recursive: true });
const BASE = "https://ak-static.cms.nba.com/referee/injury/Injury-Report_";
// The file's name took minutes on Dec 22, 2025.
const EVENING = (day) => (day >= "2025-12-22" ? ["05_30PM", "05PM"] : ["05PM", "05_30PM"]);
const LATE = (day) => (day >= "2025-12-22" ? ["09_30PM", "08_30PM"] : ["08PM", "09PM"]);

async function pull(day, times, which) {
  const file = join(CACHE, `${day}-${which}.pdf`);
  if (!existsSync(file)) {
    let body = null;
    for (const t of times) {
      const res = await fetchRetry(`${BASE}${day}_${t}.pdf`, { headers: { "User-Agent": "Mozilla/5.0" } });
      if (res.ok) { body = Buffer.from(await res.arrayBuffer()); break; }
    }
    if (!body) return null;
    writeFileSync(file, body);
  }
  try {
    return parseInjuryReport(execFileSync("pdftotext", ["-bbox", file, "-"], { encoding: "utf8", maxBuffer: 1 << 28 }));
  } catch (e) {
    if (e.code === "ENOENT") throw new Error("pdftotext is not installed; run `brew install poppler`");
    throw new Error(`${day} ${which}: ${e.message}`);
  }
}

/** Today's newest report, by quarter hours back from `now` (league time). */
export async function latestReport(day, now) {
  for (let q = Math.floor((now.h * 60 + now.m) / 15); q >= 0; q--) {
    const h = Math.floor(q / 4), m = (q % 4) * 15;
    const t = `${String(h % 12 || 12).padStart(2, "0")}_${String(m).padStart(2, "0")}${h < 12 ? "AM" : "PM"}`;
    const res = await fetchRetry(`${BASE}${day}_${t}.pdf`, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!res.ok) continue;
    const file = join(CACHE, `${day}-latest.pdf`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    return { time: t, ...parseInjuryReport(execFileSync("pdftotext", ["-bbox", file, "-"], { encoding: "utf8", maxBuffer: 1 << 28 })) };
  }
  return null;
}

/** The settled report of each day given, a few at a time. Days with none are left out. */
export async function dayReports(days) {
  const out = new Array(days.length);
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < days.length) {
      const i = next++, day = days[i];
      const [early, late] = [await pull(day, EVENING(day), "evening"), await pull(day, LATE(day), "late")];
      if (!early && !late) continue;
      const own = (r) => (r?.rows ?? []).filter((x) => x.date === day);
      const have = new Set(own(late).map((r) => r.team));
      out[i] = { day, games: (early ?? late).games, rows: [...own(late), ...own(early).filter((r) => !have.has(r.team))] };
    }
  }));
  return out.filter(Boolean);
}

export function daysFrom(a, b) {
  const out = [];
  for (let d = new Date(`${a}T12:00:00Z`); d.toISOString().slice(0, 10) <= b; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}
