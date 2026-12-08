// Spotrac's transactions page, read from its HTML into feed rows:
// { player, pos, date, type, detail }.
//
// The page has been laid out three ways since July 2026, and each change was
// noticed the same way: a reader fitted to Firecrawl's markdown parsed
// nothing and the refresh refused to write. This one reads the table itself
// (html-tables.mjs): the Date column, and in the Transaction column the
// player's link, his position after it, and the sentence that follows.
//
// What comes out has to be the row the feed already holds, to the character,
// or every re-pulled row is filed a second time. So the sentence is tidied
// into the form the feed has always stored (`tidy`), and the reader counts:
// a table row that does not come out as a transaction is a transaction
// silently dropped, and the whole page is refused.

import { readTables, columns } from "./html-tables.mjs";

export function classify(detail) {
  if (/Traded/i.test(detail)) return "Trade";
  if (/Re-Signed/i.test(detail)) return "Re-sign";
  if (/Agreed|Signed/i.test(detail)) return "Signing";
  if (/Extension|Extended/i.test(detail)) return "Extension";
  if (/Waived|Released/i.test(detail)) return "Release";
  if (/Qualifying/i.test(detail)) return "Qualifying Offer";
  if (/Option/i.test(detail)) return "Option";
  if (/Renounced/i.test(detail)) return "Renounce";
  return "Other";
}

/** Tidy a row's sentence into the form the feed has always stored. */
function tidy(sentence) {
  const detail = sentence
    // The team's code follows its name: "Utah Jazz (UTA)", one space.
    .replace(/\s*\((?=[A-Z]{2,4}\))/g, " (")
    .replace(/\s+/g, " ")
    .trim()
    // A waiver's saving used to come in brackets: "(OKC) ($2,293,651 cap
    // savings)". The table drops them.
    .replace(/\)\s*(\$[\d,]+ cap savings)$/, ") ($1)");
  // The table lowercases the first word: "signed a Two-Way contract", "utah
  // Jazz (UTA) exercised". Everything downstream reads "Signed", "Waived".
  return detail.charAt(0).toUpperCase() + detail.slice(1);
}

/** "Nov 8, 2026" → "Nov 08, 2026": the feed's form, and a row is matched to
 * the one already held by its date as written. */
const feedDate = (s) => s.trim().replace(/\s+/g, " ").replace(/^([A-Z][a-z]{2}) (\d),/, "$1 0$2,");

const COLUMNS = { date: /^date$/i, transaction: /^transaction/i };

/**
 * Returns { rows, problems }. `problems` is empty when every row of the
 * table came out as a transaction.
 */
export function parseTransactions(html) {
  const { tables } = readTables(html);
  const table = tables.find((t) => t.headers.some((h) => COLUMNS.transaction.test(h)) && t.headers.some((h) => COLUMNS.date.test(h)));
  // A window with nothing in it has no table, and that is not a problem.
  if (!table) return { rows: [], problems: [], tableFound: false };
  const c = columns(table, COLUMNS);
  const rows = [];
  const problems = [];
  for (const row of table.rows) {
    const date = c.get(row, "date");
    const cell = c.get(row, "transaction");
    const fail = (why) => problems.push(`${why}: "${row.cells.join(" | ").slice(0, 200)}"`);
    if (!/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(date.replace(/\s+/g, " ").trim())) { fail("a row has no date"); continue; }
    // The player is the first link in the sentence. A coach or an executive
    // has one too.
    const who = (row.links[c.at.transaction] ?? []).find((a) => a.text && cell.includes(a.text));
    if (!who) { fail("a row names no one"); continue; }
    // "Dec 8 · WAS · Signing John Ukomadu (F) signed a Two-Way contract ...":
    // the label, his name, his position in brackets, then the sentence.
    const after = cell.slice(cell.indexOf(who.text) + who.text.length);
    const m = after.match(/^\s*\(([^)]*)\)\s*(.*)$/s);
    if (!m || !m[2].trim()) { fail("a row has no position or no sentence after the name"); continue; }
    const detail = tidy(m[2]);
    rows.push({ player: who.text.trim(), pos: m[1].trim(), date: feedDate(date), type: classify(detail), detail });
  }
  return { rows, problems, tableFound: true };
}
