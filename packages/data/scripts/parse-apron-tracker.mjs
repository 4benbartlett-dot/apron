// Spotrac's league-wide apron tracker, read from its HTML: every team's apron
// salary and whether Spotrac shows it hard-capped.
//
// This is the reader's third form. The first was one long regex and matched
// 23 of 30 teams, because a club over an apron renders its space as
// "$-5,764,492" and the pattern expected "-$5,764,492". The second read cells
// by position, and in November 2026 Spotrac redesigned the table and it
// parsed none. The third read the header row of Firecrawl's markdown. This
// one reads the table itself (html-tables.mjs), by column name, and names
// each team from the link in its row, not from where a code sits in a string.
//
// The table checks the reading. A team's apron salary plus its room under an
// apron is that apron's line, and the line is the same for all thirty teams.
// If the thirty sums are not one number, a column was read wrong.

import { readTables, columns, money } from "./html-tables.mjs";
import { TEAM_CODES, teamByName, teamByCode } from "./teams.mjs";

const COLUMNS = {
  team: /^team$/i,
  total: /^total apron/i,
  hardCap: /^hard cap/i,
  firstSpace: /^1st apron space/i,
  secondSpace: /^2nd apron space/i,
};

/** The team a row is about: its link's title ("Denver Nuggets"), or a code in the cell. */
function teamOf(row, cell, at) {
  for (const a of row.links[at] ?? []) {
    const t = teamByName(a.title) ?? teamByName(a.text);
    if (t) return t;
  }
  for (const word of cell.split(/\s+/)) {
    const t = teamByCode(word);
    if (t) return t;
  }
  return undefined;
}

export function parseApronTracker(html) {
  const { tables } = readTables(html);
  const problems = [];
  const table = tables.find((t) => t.headers.some((h) => COLUMNS.total.test(h)));
  if (!table) return { byTeam: {}, lines: {}, problems: [`no table with a "Total Apron" column (${tables.length} tables on the page)`] };
  const c = columns(table, COLUMNS);
  if (c.missing.length) return { byTeam: {}, lines: {}, problems: [`the tracker has no column for: ${c.missing.join(", ")} (headers: ${table.headers.join(" | ")})`] };

  const byTeam = {};
  const lineOf = { first: new Map(), second: new Map() };
  for (const row of table.rows) {
    const total = c.get(row, "total");
    if (!/\$\s*[\d,]+/.test(total)) continue;
    const team = teamOf(row, c.get(row, "team"), c.at.team);
    if (!team) { problems.push(`a row names no team: "${c.get(row, "team")}"`); continue; }
    if (byTeam[team]) problems.push(`${team} appears twice`);
    const apronSalary = money(total);
    const cap = c.get(row, "hardCap");
    byTeam[team] = { apronSalary, firstApronHardCapped: /1st/i.test(cap), secondApronHardCapped: /2nd/i.test(cap) };
    // The page prints the lines rounded ("$209M"). The table has them exactly.
    for (const [k, name] of [["first", "firstSpace"], ["second", "secondSpace"]]) {
      const line = apronSalary + money(c.get(row, name));
      lineOf[k].set(line, [...(lineOf[k].get(line) ?? []), team]);
    }
  }

  const missing = TEAM_CODES.filter((t) => !byTeam[t]);
  if (missing.length) problems.push(`${30 - missing.length} of 30 teams read; missing ${missing.join(", ")}`);
  const lines = {};
  for (const [k, label] of [["first", "firstApron"], ["second", "secondApron"]]) {
    const seen = [...lineOf[k].entries()].sort((a, b) => b[1].length - a[1].length);
    lines[label] = seen[0]?.[0] ?? 0;
    if (seen.length > 1) {
      const odd = seen.slice(1).map(([line, teams]) => `${teams.join(", ")} at ${line.toLocaleString()}`).join("; ");
      problems.push(`apron salary plus room should be one ${k}-apron line for every team; ${seen[0][1].length} teams make it ${seen[0][0].toLocaleString()}, but ${odd}`);
    }
  }
  return { byTeam, lines, problems };
}
