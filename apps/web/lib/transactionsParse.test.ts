import { describe, it, expect } from "vitest";
import { parseTransactions } from "../../../packages/data/scripts/parse-transactions.mjs";

// Spotrac has laid its transactions page out three ways since July 2026, and
// each change was found the same way: a reader fitted to a rendering of the
// page read nothing, and the refresh refused to write. The reader now takes
// the page's own table: the Date column, and in the Transaction column the
// player's link, his position after it, and the sentence that follows.
//
// What it returns has to be the row the feed already holds, to the character.
// The first table reader, in November, gave "Nov 8, 2026" where the feed has
// "Nov 08, 2026": every re-pulled row would have been filed a second time.

const U = "https://www.spotrac.com/x";

/** One row as the page writes it on Dec 8, 2026. */
const row = (date: string, kind: string, team: string, sentence: string) => `<tr>
  <td class="tx-date"><time datetime="2026-12-08">${date}</time></td>
  <td class="tx-type"><span class="tx-kind">${kind}</span></td>
  <td class="tx-team"><span class="tx-logos"><a href="${U}" title="${team}"><img src="${U}" alt=""><span>${team}</span></a></span></td>
  <td class="tx-info"><div class="lg-player"><span class="lg-shot"><img src="${U}" alt=""></span>
    <span class="tx-text"><span class="lg-meta">${date.replace(/, \d{4}$/, "")} · ${team} · <span class="tx-kind">${kind}</span></span>
    <span class="tx-sentence">${sentence}</span></span></div></td></tr>`;
const who = (name: string, pos: string) => `<a class="link" href="${U}">${name}</a> <span class="tx-pos">(${pos})</span>`;
const team = (name: string, code: string) => `<a class="tx-team-link" href="${U}">${name}</a> <span class="tx-code">(${code})</span>`;
const page = (rows: string[], headers = ["Date", "Type", "Team", "Transaction"]) =>
  `<html><body><table class="tx-table"><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></body></html>`;

const ROWS = [
  row("Dec 8, 2026", "Signing", "WAS", `${who("John Ukomadu", "F")} signed a Two-Way contract with ${team("Washington Wizards", "WAS")}`),
  row("Nov 8, 2026", "Trade", "OKC", `${who("Nique Clifford", "SF")} traded to ${team("Oklahoma City", "OKC")} from ${team("Sacramento", "SAC")} for a 2028 2nd round pick and a 2030 2nd round pick`),
  row("Nov 8, 2026", "Waiver", "OKC", `${who("Dalen Terry", "SG")} waived by ${team("Oklahoma City Thunder", "OKC")}$2,293,651 cap savings`),
  `<tr class="tx-ad"><td colspan="4"></td></tr>`,
  row("Nov 2, 2026", "Option", "NOP", `${who("AJ Johnson", "SG")} new Orleans Pelicans (NOP) declined $5.49 million Team Option for 2027-28`),
  row("Nov 16, 2026", "Fine", "CHI", `${who("Matas Buzelis", "SF")} fined $25,000 for Obscene Gesture against ${team("Minnesota", "MIN")} - for obscene gesture towards the spectator stands at the conclusion of the CHI-MIN game`),
  row("Nov 29, 2026", "Signing", "WAS", `${who("Adam Caporn", "COA")} signed a contract with ${team("Washington Wizards", "WAS")} as interim head coach`),
];

describe("Spotrac's transactions table", () => {
  it("gives each row as the feed already holds it", () => {
    const { rows, problems } = parseTransactions(page(ROWS));
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { player: "John Ukomadu", pos: "F", date: "Dec 08, 2026", type: "Signing", detail: "Signed a Two-Way contract with Washington Wizards (WAS)" },
      { player: "Nique Clifford", pos: "SF", date: "Nov 08, 2026", type: "Trade", detail: "Traded to Oklahoma City (OKC) from Sacramento (SAC) for a 2028 2nd round pick and a 2030 2nd round pick" },
      { player: "Dalen Terry", pos: "SG", date: "Nov 08, 2026", type: "Release", detail: "Waived by Oklahoma City Thunder (OKC) ($2,293,651 cap savings)" },
      { player: "AJ Johnson", pos: "SG", date: "Nov 02, 2026", type: "Option", detail: "New Orleans Pelicans (NOP) declined $5.49 million Team Option for 2027-28" },
      { player: "Matas Buzelis", pos: "SF", date: "Nov 16, 2026", type: "Other", detail: "Fined $25,000 for Obscene Gesture against Minnesota (MIN) - for obscene gesture towards the spectator stands at the conclusion of the CHI-MIN game" },
      { player: "Adam Caporn", pos: "COA", date: "Nov 29, 2026", type: "Signing", detail: "Signed a contract with Washington Wizards (WAS) as interim head coach" },
    ]);
  });

  it("reads the same rows when the columns are reordered and one is added", () => {
    // Move the Transaction cell first and add a column: the reader asks for
    // each column by name.
    const reorder = (r: string) => {
      const cells = [...r.matchAll(/<td[\s\S]*?<\/td>(?=\s*(?:<td|<\/tr>))/g)].map((m) => m[0]);
      return cells.length === 4 ? `<tr>${cells[3]}<td>new</td>${cells[0]}${cells[2]}${cells[1]}</tr>` : r;
    };
    const a = parseTransactions(page(ROWS));
    const b = parseTransactions(page(ROWS.map(reorder), ["Transaction", "Notes", "Date", "Team", "Type"]));
    expect(b.problems).toEqual([]);
    expect(b.rows).toEqual(a.rows);
  });

  it("leaves out the advertisement rows the page puts in the table, and nothing else", () => {
    const { rows } = parseTransactions(page(ROWS));
    expect(rows).toHaveLength(ROWS.length - 1);
  });

  it("refuses a page with a row it cannot read, and prints the row", () => {
    const broken = `<tr><td>Dec 8, 2026</td><td>Signing</td><td>WAS</td><td>somebody signed something</td></tr>`;
    const { problems } = parseTransactions(page([...ROWS, broken]));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/names no one.*somebody signed something/);
  });

  it("a window with nothing in it reads as no rows and no problem", () => {
    expect(parseTransactions("<html><body><p>No transactions found.</p></body></html>")).toMatchObject({ rows: [], problems: [], tableFound: false });
  });
});
