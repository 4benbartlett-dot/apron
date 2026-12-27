// Spotrac's upcoming-decisions pages (options, guarantee dates, qualifying
// offers, extension windows), read from their HTML by what the columns are
// called. The fifth Spotrac page to be redesigned out from under a reader
// fitted to Firecrawl's markdown (found Dec 26, 2026; the file had sat at
// Oct 14). Same rule as the other four: ask for a column by name, and hold the
// reading to the page.
//
// The page prints "Jan 6" with "Wed" under it and no year, a table to a
// month. The year is the first one, from the day the page was pulled, in which
// that date falls on that weekday. A row whose weekday fits neither this year
// nor the next is refused, so a misread date cannot pass for a real one.

import { columns, money, readTables } from "./html-tables.mjs";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CODE_FIX = { WSH: "WAS", GS: "GSW", NO: "NOP", NY: "NYK", SA: "SAS", PHO: "PHX", BRK: "BKN", CHO: "CHA", UTAH: "UTA" };
/** Spotrac's word for each decision, and the one the site stores. */
const KINDS = {
  "extension eligible": ["EXTENSION ELIGIBLE", "Extension Eligible"],
  "guarantee date": ["GUARANTEED", "Guaranteed"],
  "team option": ["CLUB", "Club Option"],
  "player option": ["PLAYER", "Player Option"],
  "qualifying offer": ["RFA / QO", "Qualifying Offer"],
};

/** ("Jan 6Wed", "2026-12-26") → "1/6/2027"; null when no year fits. */
export function datedOn(cell, pulled) {
  const m = String(cell).match(/^([A-Z][a-z]{2})[a-z]* (\d{1,2})\s*([A-Z][a-z]{2})/);
  const month = m ? MONTHS.indexOf(m[1]) : -1;
  if (month < 0) return null;
  const from = Number(pulled.slice(0, 4));
  for (const year of [from, from + 1]) {
    const d = new Date(Date.UTC(year, month, Number(m[2])));
    if (d.getUTCMonth() !== month || d.toISOString().slice(0, 10) < pulled) continue;
    if (DAYS[d.getUTCDay()] === m[3]) return `${month + 1}/${Number(m[2])}/${year}`;
  }
  return null;
}

/**
 * { rows: [{ date, player, team, kind, season, amount, note }], problems }.
 * `season` is the one the decision is about: a guarantee date, or an option.
 * `problems` is empty when every row of every month's table was read.
 */
export function parseUpcoming(html, pulled) {
  const { tables } = readTables(html);
  const spec = { date: /^date$/i, player: /^player$/i, team: /^team$/i, type: /^type$/i, details: /^details$/i, amount: /^amount$/i };
  const months = tables.filter((t) => columns(t, spec).missing.length === 0);
  if (!months.length) return { rows: [], problems: [`no table with the columns ${Object.keys(spec).join(", ")}`] };
  const rows = [];
  const problems = [];
  for (const table of months) {
    const col = columns(table, spec);
    for (const r of table.rows) {
      const player = r.links[col.at.player]?.[0]?.text ?? "";
      const code = col.get(r, "team");
      const team = CODE_FIX[code] ?? code;
      const kind = KINDS[col.get(r, "type").toLowerCase()];
      const date = datedOn(col.get(r, "date"), pulled);
      const season = col.get(r, "details").match(/^\d{4}-\d{2}/)?.[0];
      const what = player || r.cells.join(" | ");
      if (!player) problems.push(`${what}: no player`);
      else if (!/^[A-Z]{3}$/.test(team)) problems.push(`${what}: no team in "${code}"`);
      else if (!kind) problems.push(`${what}: "${col.get(r, "type")}" is not a decision this reader knows`);
      else if (!date) problems.push(`${what}: "${col.get(r, "date")}" is not a day in the year after ${pulled}`);
      else if (!season) problems.push(`${what}: no season in "${col.get(r, "details")}"`);
      else {
        // "2027-28 salary guaranteeday of NBA Draft 2nd Round - TBD": the
        // season and the kind again, then whatever Spotrac adds.
        const more = col.get(r, "details").replace(/^\d{4}-\d{2}\s*(extension eligible|salary guarantee|team option|player option|qualifying offer)?/i, "").trim();
        rows.push({ date, player, team, kind: kind[0], season, amount: money(col.get(r, "amount")), note: more ? `${kind[1]} — ${more}` : kind[1] });
      }
    }
  }
  return { rows, problems };
}
