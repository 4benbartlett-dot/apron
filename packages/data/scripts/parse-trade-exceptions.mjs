// Spotrac's trade-exception page, read from its HTML by what the columns are
// called. The fourth Spotrac page to be redesigned out from under a reader
// fitted to Firecrawl's markdown (Dec 18, 2026: the team moved from a logo
// link to a text link with the exception's type under it, and the reader
// matched no row). Same rule as the other three: ask for a column by name,
// and hold the reading to the page. Here that is: every row of the table
// comes out as an exception, with a team, a day it expires, and no more left
// than it started with.

import { columns, money, readTables } from "./html-tables.mjs";

const MONTHS = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
const CODE_FIX = { WSH: "WAS", GS: "GSW", NO: "NOP", NY: "NYK", SA: "SAS", PHO: "PHX", BRK: "BKN", CHO: "CHA", UTAH: "UTA" };

/** "Dec 16, 2027Thu" → "2027-12-16"; null when it is not a date. */
function iso(s) {
  const m = String(s).match(/([A-Z][a-z]{2})[a-z]* (\d{1,2}), (\d{4})/);
  return m && MONTHS[m[1]] ? `${m[3]}-${MONTHS[m[1]]}-${m[2].padStart(2, "0")}` : null;
}

/**
 * { rows: [{ team, player, expires, original, amount }], problems }.
 * `problems` is empty when the table was found and every row in it was read.
 */
export function parseSpotracExceptions(html) {
  const { tables } = readTables(html);
  const spec = { team: /^team$/i, type: /^exception$/i, from: /created from/i, expires: /^expires$/i, original: /^original$/i, amount: /^available$/i };
  const table = tables.find((t) => columns(t, spec).missing.length === 0);
  if (!table) return { rows: [], problems: [`no table with the columns ${Object.keys(spec).join(", ")}`] };
  const col = columns(table, spec);
  const rows = [];
  const problems = [];
  for (const r of table.rows) {
    const code = r.links[col.at.team]?.[0]?.text ?? "";
    const team = CODE_FIX[code] ?? code;
    const from = col.get(r, "from");
    // "Peyton Watson trade with CLE - unusable if over 2nd Apron", and
    // "John Collins trade with DETMax Strus, $16,660,836" once part is used:
    // the name is what comes before "trade with".
    const player = from.replace(/\s+trade with\s+[A-Z]{2,4}.*$/, "").trim();
    const expires = iso(col.get(r, "expires"));
    const original = money(col.get(r, "original"));
    const amount = money(col.get(r, "amount"));
    const what = `${code || "?"} "${from}"`;
    if (!/^[A-Z]{3}$/.test(team)) problems.push(`${what}: no team`);
    else if (!player) problems.push(`${what}: no player`);
    else if (!expires) problems.push(`${what}: no expiry in "${col.get(r, "expires")}"`);
    else if (!(original > 0) || amount < 0 || amount > original) problems.push(`${what}: ${amount} left of ${original}`);
    else rows.push({ team, player, expires, original, amount });
  }
  return { rows, problems };
}
