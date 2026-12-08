// Read the tables of an HTML page the way a person does: by what each column
// is called, not by where it sits.
//
// Three readers here were fitted to Firecrawl's markdown rendering of a
// Spotrac page, cell by position, and Spotrac redesigned all three pages in
// three weeks (the apron tracker Nov 20, the transactions feed Nov 21, the
// team cap tables Dec 7). Each time the reader matched nothing. Markdown is a
// second-hand copy: it glues stacked header labels together ("Cap HitCap
// Hit"), wraps digits in emphasis ("$48 _,_ 967 _,_ 380"), and changes when
// the page's inner markup does, even if the table is the same table. The
// <table> underneath has header cells and body cells, and those survive.
//
// So: take the HTML, find each table, name its columns from its own header
// row, and let the caller ask for a column by name. A column that moves, or a
// new one beside it, changes nothing. A column that is renamed is reported by
// name, which is a one-line fix and not a morning.

import { load } from "cheerio";

const clean = (s) => String(s ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();

/** "$48,967,380" → 48967380; "-$50,739,403" → -50739403; "-" or "" → 0. */
export function money(s) {
  const text = clean(s);
  const digits = text.replace(/[^\d]/g, "");
  if (!digits) return 0;
  const v = Number(digits);
  return /^\(|^-|\$-|-\$/.test(text) ? -v : v;
}

/**
 * Every table on the page that has rows, as
 *   { id, headers: string[], rows: Row[] }
 * where a Row is { cells: string[], link, links, notes } — `cells` the text of
 * each cell, `link` the first anchor in the row ({ text, title, href }),
 * `links` every anchor cell by cell, `notes` any small print in the first
 * cell that is not the link (a "WAIVED" tag). A row with nothing in it (the
 * pages put advertisements in table rows) is left out.
 * A table with no header row gets headers of [] and is still returned: a
 * totals table is found by what its first cells say.
 */
export function readTables(html) {
  const $ = load(html);
  const out = [];
  $("table").each((_, t) => {
    const $t = $(t);
    const trs = $t.find("tbody tr").length ? $t.find("tbody tr") : $t.find("tr");
    if (!trs.length) return;
    // The last header row is the one that names the columns.
    const headRow = $t.find("thead tr").last();
    const headers = headRow.find("th,td").map((_, c) => clean($(c).text())).get();
    const rows = [];
    trs.each((_, tr) => {
      const $tr = $(tr);
      const tds = $tr.find("th,td");
      if (!tds.length) return;
      const cells = tds.map((_, c) => clean($(c).text())).get();
      if (!cells.some(Boolean)) return;
      const anchor = (a) => ({ text: clean($(a).text()), title: clean($(a).attr("title")), href: $(a).attr("href") ?? "" });
      const a = $tr.find("a").first();
      const first = tds.first();
      const notes = first
        .find("span,small,em")
        .filter((_, e) => !$(e).find("a").length && !$(e).hasClass("d-none"))
        .map((_, e) => clean($(e).text()))
        .get()
        .filter(Boolean);
      rows.push({
        cells,
        link: a.length ? anchor(a) : null,
        links: tds.map((_, c) => [$(c).find("a").map((_, x) => anchor(x)).get()]).get(),
        notes,
      });
    });
    if (rows.length) out.push({ id: $t.attr("id") ?? "", headers, rows });
  });
  return { tables: out, text: clean($("body").text()) };
}

/** Index of the first column whose header matches `re` and not `not`. -1 if none. */
export function column(table, re, not) {
  return table.headers.findIndex((h) => re.test(h) && !(not && not.test(h)));
}

/** A reader for one table: `get(row, name)` by the column names given, and
 * the list of names it could not find. */
export function columns(table, spec) {
  const at = {};
  const missing = [];
  for (const [name, def] of Object.entries(spec)) {
    const [re, not] = Array.isArray(def) ? def : [def];
    at[name] = column(table, re, not);
    if (at[name] < 0) missing.push(name);
  }
  return { at, missing, get: (row, name) => (at[name] >= 0 ? (row.cells[at[name]] ?? "") : "") };
}
