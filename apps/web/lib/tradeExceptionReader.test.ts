import { describe, it, expect } from "vitest";
import { parseSpotracExceptions } from "../../../packages/data/scripts/parse-trade-exceptions.mjs";

// Spotrac's trade-exception page, Dec 18, 2026. The reader had matched a row
// of Firecrawl's markdown that began with a date and a logo link. The page
// now opens each row with the team as a text link and the exception's type
// under it, and the reader matched nothing: the file had sat at Nov 9 with
// newer exceptions added by hand. It is read by column name now.
const U = "https://www.spotrac.com/x";
type Row = { team: string; from: string; small?: string; expires: string; original: string; left: string };
const ROWS: Row[] = [
  { team: "DEN", from: "Zeke Nnaji trade with LAC", expires: "Dec 16, 2027", original: "$7,466,667", left: "$7,466,667" },
  { team: "DEN", from: "Payton Watson trade with CLE - unusable if over 2nd Apron", expires: "Aug 20, 2027", original: "$10,232,558", left: "$10,232,558" },
  { team: "LAC", from: "John Collins trade with DET", small: "Max Strus, $16,660,836", expires: "Jul 8, 2027", original: "$17,000,000", left: "$339,164" },
  { team: "PHO", from: "Jalen Green trade with NOP", expires: "Dec 3, 2027", original: "$3,466,095", left: "$3,466,095" },
];
function page(rows: Row[] = ROWS, order = ["Team", "Exception", "Created From", "Expires", "Original", "Available"]) {
  const cell = (r: Row): Record<string, string> => ({
    Team: `<td><div><span><span><a class="link" href="${U}" title="x">${r.team}</a></span> <span class="lg-meta">Traded Player · Exp. ${r.expires}</span></span></div></td>`,
    Exception: `<td><span class="lg-chip">Traded Player</span></td>`,
    "Created From": `<td>${r.from}${r.small ? `<small>${r.small}</small>` : ""}</td>`,
    Expires: `<td>${r.expires}<small>Thu</small></td>`,
    Original: `<td>${r.original}</td>`,
    Available: `<td>${r.left}<span class="up-bar" title="2% left"><span style="width:2%"></span></span></td>`,
  });
  return `<table><thead><tr>${order.map((h) => `<th><span class="info">${h}</span></th>`).join("")}</tr></thead><tbody>${rows
    .map((r) => `<tr>${order.map((h) => cell(r)[h]).join("")}</tr>`)
    .join("")}</tbody></table>`;
}

describe("Spotrac's trade exceptions, read by what the columns are called", () => {
  it("reads every row: team, player, expiry, what it arose at and what is left", () => {
    const { rows, problems } = parseSpotracExceptions(page());
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { team: "DEN", player: "Zeke Nnaji", expires: "2027-12-16", original: 7_466_667, amount: 7_466_667 },
      { team: "DEN", player: "Payton Watson", expires: "2027-08-20", original: 10_232_558, amount: 10_232_558 },
      { team: "LAC", player: "John Collins", expires: "2027-07-08", original: 17_000_000, amount: 339_164 },
      { team: "PHX", player: "Jalen Green", expires: "2027-12-03", original: 3_466_095, amount: 3_466_095 },
    ]);
  });

  it("reads the same rows with the columns in another order", () => {
    const moved = parseSpotracExceptions(page(ROWS, ["Expires", "Available", "Team", "Created From", "Exception", "Original"]));
    expect(moved).toEqual(parseSpotracExceptions(page()));
  });

  it("refuses a page whose table it cannot find, and names a row it cannot read", () => {
    expect(parseSpotracExceptions("<table><thead><tr><th>Team</th><th>Cap</th></tr></thead><tbody><tr><td>DEN</td><td>$1</td></tr></tbody></table>").problems).toHaveLength(1);
    const bad = parseSpotracExceptions(page([{ ...ROWS[0]!, expires: "soon" }, { ...ROWS[2]!, left: "$18,000,000" }]));
    expect(bad.rows).toEqual([]);
    expect(bad.problems).toEqual(['DEN "Zeke Nnaji trade with LAC": no expiry in "soonThu"', 'LAC "John Collins trade with DETMax Strus, $16,660,836": 18000000 left of 17000000']);
  });
});
