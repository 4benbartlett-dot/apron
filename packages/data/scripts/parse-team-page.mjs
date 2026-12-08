// Spotrac's team cap page, read from its HTML into the rows the outside check
// compares against: active roster, two-ways, dead money, cap holds,
// exceptions, and the page's own totals.
//
// Two things make this hold up when the page is redesigned.
//
// 1. Tables are recognised by the columns they have and read by column name
//    (html-tables.mjs). The roster table is the one with a "Base Salary"
//    column, the holds table the one with "Qualifying Offer", wherever they
//    sit and whatever sits beside them.
//
// 2. The page checks the reading. It prints its own totals (Active Roster,
//    Dead Money, Cap Holds, Total Cap), so the rows are added up and compared
//    to them. A reader that silently dropped a row, or took the wrong column
//    for the cap hit, cannot pass. `reconcile` returns what did not add up,
//    and the scraper keeps the old page when anything is listed.

//
// Spotrac serves this page two ways, and on Dec 7, 2026 served both at once:
// the full tables, and for Boston and Indiana a short rendering with a rank,
// a name and a cap hit and nothing else. The short one is read too, as
// `detail: "caps"`. Its two lists carry no label a reader can trust, so each
// is matched to the total it adds up to: the list that sums to "Active
// Roster" is the roster. The scraper then carries base salary, incentives
// and guarantee forward from the last full page for every player whose cap
// hit has not moved, and says so.

import { readTables, columns, money } from "./html-tables.mjs";

const POSITION = /^(PG|SG|SF|PF|C|G|F|WING)$/;
const isPlayerRow = (row) => /\/nba\/player\//.test(row.link?.href ?? "") && (row.link?.title || row.link?.text);
// A row's name is its player link. A cap hold for a draft pick has no player
// and no link, and is named by what its first cell says.
const playerName = (row) => (isPlayerRow(row) ? row.link.title || row.link.text : (row.cells[0] ?? ""));
/** A row of the table proper: it has a name and a dollar figure for its cap hit. */
const hasCapHit = (c) => (row) => playerName(row) && /\$\s*[\d,]+/.test(c.get(row, "cap"));

const ROSTER = {
  pos: /^pos/i,
  type: /^type/i,
  cap: [/cap hit/i, /pct|%/i],
  base: /base salary/i,
  likely: [/likely/i, /unlikely/i],
  unlikely: /unlikely/i,
  tradeBonus: /trade bonus/i,
  guaranteed: /guaranteed/i,
};
const HOLDS = { pos: /^pos/i, type: /^type/i, cap: [/cap hit/i, /pct|%/i], qo: /qualifying/i };
const DEAD = { cap: [/cap hit/i, /pct|%/i] };
const EXCEPTIONS = { type: /^type/i, reason: /^reason/i, usedOn: /^used on/i, expires: /^expires/i, original: /^original/i, available: /^available/i };

/** What kind of table this is, from its header names alone. */
function kindOf(table) {
  const h = table.headers.join(" | ");
  if (/qualifying offer/i.test(h)) return "holds";
  if (/base salary/i.test(h)) {
    // Three tables can have the roster's columns. The roster's own header
    // counts its players against fifteen. A two-way table says so. Anything
    // else in that shape is not on the roster: the Clippers' 2027-28 page
    // has "Pending Transactions" above it, a sign-and-trade not yet made,
    // and the page's Active Roster total does not include it.
    const first = table.headers[0] ?? "";
    if (/of 15/.test(first)) return "active";
    if (/two-?way/i.test(table.id) || /TW\)/.test(first)) return "twoWay";
    return "pending";
  }
  if (/^type/i.test(table.headers[0] ?? "") && /reason/i.test(h)) return "exceptions";
  if (/^player/i.test(table.headers[0] ?? "") && /cap hit/i.test(h)) return "dead";
  // The short rendering: rank, player, cap hit.
  if (table.headers.some((x) => /^player$/i.test(x)) && /cap hit/i.test(h)) return "capList";
  if (table.rows.some((r) => /^active roster$/i.test(r.cells[0] ?? ""))) return "totals";
  return null;
}

export function parseTeamPage(html) {
  const { tables, text } = readTables(html);
  const out = { detail: "full", active: [], twoWay: [], pending: [], dead: [], holds: [], exceptions: [], summary: { hardCap: null } };
  const seen = new Set();
  const problems = [];
  const capLists = [];

  for (const table of tables) {
    const kind = kindOf(table);
    if (!kind) continue;
    seen.add(kind);
    if (kind === "active" || kind === "twoWay" || kind === "pending") {
      const c = columns(table, ROSTER);
      if (c.missing.length) problems.push(`${kind} table has no column for: ${c.missing.join(", ")} (headers: ${table.headers.join(" | ")})`);
      for (const row of table.rows.filter(hasCapHit(c))) {
        const g = c.get(row, "guaranteed");
        out[kind].push({
          name: playerName(row), pos: c.get(row, "pos"), type: c.get(row, "type"),
          cap: money(c.get(row, "cap")), base: money(c.get(row, "base")), likely: money(c.get(row, "likely")),
          unlikely: money(c.get(row, "unlikely")), tradeBonus: money(c.get(row, "tradeBonus")),
          guaranteed: money(g), nonGuaranteed: g === "-" || g === "",
        });
      }
    } else if (kind === "dead") {
      const c = columns(table, DEAD);
      if (c.missing.length) problems.push(`dead-money table has no column for: ${c.missing.join(", ")}`);
      for (const row of table.rows.filter(hasCapHit(c))) {
        // The small print under the name: his position, then a tag such as
        // WAIVED where there is one. The tag is the flag.
        const flag = row.notes.filter((n) => /^[A-Z][A-Z -]+$/.test(n) && !POSITION.test(n)).join(" ");
        out.dead.push({ name: playerName(row), flag, cap: money(c.get(row, "cap")) });
      }
    } else if (kind === "holds") {
      const c = columns(table, HOLDS);
      if (c.missing.length) problems.push(`cap-holds table has no column for: ${c.missing.join(", ")}`);
      for (const row of table.rows.filter(hasCapHit(c))) {
        // The rights he is held under ("Early Bird", "Two-Way") sit in a
        // column with no header.
        const rights = row.cells.find((x, i) => i > 0 && !table.headers[i] && x) ?? "";
        out.holds.push({ name: playerName(row), pos: c.get(row, "pos"), type: c.get(row, "type"), cap: money(c.get(row, "cap")), qo: money(c.get(row, "qo")), rights });
      }
    } else if (kind === "exceptions") {
      const c = columns(table, EXCEPTIONS);
      if (c.missing.length) problems.push(`exceptions table has no column for: ${c.missing.join(", ")}`);
      for (const row of table.rows) {
        if (!/\$[\d,]+/.test(c.get(row, "original"))) continue;
        const expires = c.get(row, "expires");
        const [m, d, y] = (expires.match(/(\d+)\/(\d+)\/(\d{4})/) ?? []).slice(1);
        out.exceptions.push({
          type: c.get(row, "type"), reason: c.get(row, "reason"), usedOn: c.get(row, "usedOn"),
          expires: y ? `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : expires,
          original: money(c.get(row, "original")), available: money(c.get(row, "available")),
        });
      }
    } else if (kind === "capList") {
      const c = columns(table, { player: /^player$/i, cap: [/cap hit/i, /pct|%/i] });
      capLists.push(
        table.rows
          .filter((row) => c.get(row, "player"))
          // "Jayson Tatum (PF, 28)": the name is the link, or what is before the bracket.
          .map((row) => {
            const [, pos = ""] = c.get(row, "player").match(/\(([A-Z]+)[,)]/) ?? [];
            return { name: (isPlayerRow(row) ? playerName(row) : c.get(row, "player").replace(/\s*\(.*$/, "")).trim(), pos, cap: money(c.get(row, "cap")) };
          }),
      );
    } else if (kind === "totals") {
      // Totals come in blocks ("Salary Cap", "Aprons" / "1st Apron Summary"),
      // and the older page calls every block's total "Total Allocations".
      let block = "";
      for (const r of table.rows) {
        const label = r.cells[0] ?? "";
        const v = r.cells[1] ?? "";
        if (!/\$/.test(v) || /summary$/i.test(label)) { if (label) block = label; continue; }
        if (/^active roster$/i.test(label)) out.summary.activeRoster ??= money(v);
        else if (/^dead money$/i.test(label)) out.summary.deadMoney ??= money(v);
        else if (/^cap holds?$/i.test(label)) out.summary.capHold ??= money(v);
        else if (/^total cap$/i.test(label)) out.summary.capTotal ??= money(v);
        else if (/^apron salar/i.test(label)) out.summary.apronTotal ??= money(v);
        else if (/^total allocations$/i.test(label)) {
          if (/1st apron/i.test(block)) out.summary.apronTotal ??= money(v);
          else if (!/apron/i.test(block)) out.summary.capTotal ??= money(v);
        }
        if (/^1st apron/i.test(label) && /hard-?capped/i.test(r.cells.join(" "))) out.summary.hardCap ??= "first_apron";
        if (/^2nd apron/i.test(label) && /hard-?capped/i.test(r.cells.join(" "))) out.summary.hardCap ??= "second_apron";
      }
    }
  }
  // The short rendering: give each unlabeled list to the total it adds up to.
  if (!seen.has("active") && capLists.length) {
    out.detail = "caps";
    const total = (xs) => xs.reduce((a, x) => a + x.cap, 0);
    const take = (want) => {
      const i = capLists.findIndex((xs) => want != null && total(xs) === want);
      return i < 0 ? null : capLists.splice(i, 1)[0];
    };
    const roster = take(out.summary.activeRoster);
    if (roster) {
      seen.add("active");
      out.active = roster.map((r) => ({ ...r, type: "", base: r.cap, likely: 0, unlikely: 0, tradeBonus: 0, guaranteed: 0, nonGuaranteed: false }));
    }
    out.holds = (take(out.summary.capHold) ?? []).map((r) => ({ ...r, type: "", qo: 0, rights: "" }));
    out.dead = (take(out.summary.deadMoney) ?? []).map((r) => ({ name: r.name, flag: "", cap: r.cap }));
    if (capLists.length) problems.push(`${capLists.length} list(s) of cap hits add up to none of the page's totals`);
  }
  // The older page said it in a sentence.
  const hc = text.match(/currently hard-capped at the (first|second) apron/i);
  if (hc && !out.summary.hardCap) out.summary.hardCap = `${hc[1].toLowerCase()}_apron`;

  for (const need of ["active", "totals"]) if (!seen.has(need)) problems.push(`no ${need} table found (tables seen: ${[...seen].join(", ") || "none"})`);
  out.problems = [...problems, ...reconcile(out)];
  return out;
}

/** The rows against the page's own totals. Empty when everything adds up. */
export function reconcile(page) {
  const sum = (xs) => xs.reduce((s, x) => s + (x.cap || 0), 0);
  const s = page.summary;
  const off = [];
  // A team with no dead money or no cap holds prints no row for it. That is
  // a zero, and only a problem if rows were read with no total to hold them to.
  const check = (label, rows, total, required) => {
    if (total == null) {
      if (required || rows !== 0) off.push(`the page prints no "${label}" total, and its rows add to ${rows.toLocaleString()}`);
      return;
    }
    if (rows !== total) off.push(`${label}: rows add to ${rows.toLocaleString()}, the page says ${total.toLocaleString()}`);
  };
  check("Active Roster", sum(page.active) + sum(page.twoWay), s.activeRoster, true);
  check("Dead Money", sum(page.dead), s.deadMoney, false);
  check("Cap Holds", sum(page.holds), s.capHold, false);
  const parts = (s.activeRoster ?? 0) + (s.deadMoney ?? 0) + (s.capHold ?? 0);
  if (s.capTotal == null) off.push(`the page prints no cap total`);
  else if (s.capTotal !== parts) off.push(`the cap total ${s.capTotal.toLocaleString()} is not its parts added (${parts.toLocaleString()})`);
  if (s.apronTotal == null) off.push(`the page prints no apron total`);
  return off;
}
