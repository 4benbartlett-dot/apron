import { describe, it, expect } from "vitest";
import { parseTeamPage } from "../../../packages/data/scripts/parse-team-page.mjs";

// Spotrac redesigned three pages in three weeks, and each time a reader fitted
// to the old page by cell position matched nothing. On Dec 7, 2026 it was the
// team cap tables: sixty pages fetched, none read. The reader now takes the
// HTML, finds each table by the columns it has, reads each column by name,
// and adds the rows up against the totals the page prints. These pin what
// that buys: a column can move, a new one can appear, the page can come in
// its short rendering, and a wrong reading cannot pass.

const U = "https://www.spotrac.com/nba/player/_/id/1/x";
const money = (n: number) => "$" + n.toLocaleString("en-US");
const player = (name: string, note = "") =>
  `<td><span class="d-none">${name.split(" ").pop()}</span><a href="${U}" title="${name}">${name}</a><span>SF · 28</span>${note ? `<span>${note}</span>` : ""}</td>`;

type Row = { name: string; cap: number; base?: number; likely?: number; unlikely?: number; guaranteed?: number };
const ROSTER: Row[] = [
  { name: "Zach LaVine", cap: 48_967_380 },
  { name: "Domantas Sabonis", cap: 45_472_000, unlikely: 2_600_000 },
  { name: "Gabe Vincent", cap: 1_970_799, base: 1_970_799, guaranteed: 0 },
];
const active = ROSTER.reduce((s, r) => s + r.cap, 0);

/** The full page, with the roster table's columns in whatever order is given. */
function fullPage(order: string[], opts: { dropLast?: boolean; holds?: boolean; was?: Record<string, string> } = {}) {
  const cell: Record<string, (r: Row) => string> = {
    Pos: () => "<td>SF</td>",
    Age: () => "<td>28</td>",
    Type: () => "<td>FA</td>",
    "Cap Hit Cap Hit": (r) => `<td>${money(r.cap)}</td>`,
    "Cap Hit Pct League Cap": () => "<td>29.68%</td>",
    "Base Salary": (r) => `<td>${money(r.base ?? r.cap)}</td>`,
    "Incentives Likely": (r) => `<td>${r.likely ? money(r.likely) : "-"}</td>`,
    "Incentives Unlikely": (r) => `<td>${r.unlikely ? money(r.unlikely) : "-"}</td>`,
    "Trade Bonus Proration": () => "<td>-</td>",
    Guaranteed: (r) => `<td>${r.guaranteed === 0 ? "-" : money(r.guaranteed ?? r.cap)}</td>`,
    "Cash Paid": () => "<td>$1</td>",
  };
  const rows = opts.dropLast ? ROSTER.slice(0, -1) : ROSTER;
  return `<html><body>
    <table id="table_active"><thead><tr><th>Player (3 of 15 + 0 of 3 TW)</th>${order.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${player(r.name)}${order.map((h) => cell[opts.was?.[h] ?? h]!(r)).join("")}</tr>`).join("")}</tbody></table>
    <table id="table_dead"><thead><tr><th>Player (1)</th><th>Pos</th><th></th><th>Cap Hit Cap Hit</th></tr></thead>
      <tbody><tr>${player("DeMar DeRozan", "WAIVED")}<td>SF</td><td></td><td>$3,333,333</td></tr></tbody></table>
    ${opts.holds === false ? "" : `<table id="table_cap-hold"><thead><tr><th>Player (2)</th><th>Pos</th><th>Type</th><th>Cap Hit Cap Hit</th><th>Qualifying Offer</th><th></th></tr></thead>
      <tbody><tr>${player("Russell Westbrook")}<td>PG</td><td>FA</td><td>$2,449,421</td><td>-</td><td>Non-Bird</td></tr>
      <tr><td>2027 Round 1 Pick</td><td></td><td>DRAFT</td><td>$1,432,161</td><td>-</td><td></td></tr></tbody></table>`}
    <table><thead><tr><th>Type</th><th>Reason</th><th>Used On</th><th>Expires</th><th>Original</th><th>Available</th></tr></thead>
      <tbody><tr><td>Trade</td><td>Nique Clifford trade with OKC</td><td></td><td>11/8/2027</td><td>$3,263,400</td><td>$3,263,400</td></tr></tbody></table>
    <table class="cap-nba-totals"><tbody>
      <tr><th>Salary Cap</th><th>2026-27</th></tr>
      <tr><td>Active Roster</td><td>${money(active)}</td></tr>
      <tr><td>Dead Money</td><td>$3,333,333</td></tr>
      ${opts.holds === false ? "" : "<tr><td>Cap Holds</td><td>$3,881,582</td></tr>"}
      <tr><td>Total Cap</td><td>${money(active + 3_333_333 + (opts.holds === false ? 0 : 3_881_582))}</td></tr>
      <tr><th>Aprons</th><th>2026-27</th></tr>
      <tr><td>1st Apron</td><td>Hard-capped$209,015,000</td></tr>
      <tr><td>Apron Salaries</td><td>${money(active + 3_333_333 + 2_600_000)}</td></tr>
    </tbody></table></body></html>`;
}
const TODAY = ["Pos", "Age", "Type", "Cap Hit Cap Hit", "Cap Hit Pct League Cap", "Base Salary", "Incentives Likely", "Incentives Unlikely", "Trade Bonus Proration", "Guaranteed"];

describe("Spotrac's team page, read by column name", () => {
  it("reads the page as it is laid out on Dec 7, 2026", () => {
    const p = parseTeamPage(fullPage(TODAY));
    expect(p.problems).toEqual([]);
    expect(p.detail).toBe("full");
    expect(p.active.map((r) => r.name)).toEqual(["Zach LaVine", "Domantas Sabonis", "Gabe Vincent"]);
    expect(p.active[1]).toMatchObject({ cap: 45_472_000, base: 45_472_000, likely: 0, unlikely: 2_600_000, guaranteed: 45_472_000, nonGuaranteed: false });
    expect(p.active[2]).toMatchObject({ cap: 1_970_799, guaranteed: 0, nonGuaranteed: true });
    expect(p.dead).toEqual([{ name: "DeMar DeRozan", flag: "WAIVED", cap: 3_333_333 }]);
    expect(p.exceptions).toEqual([{ type: "Trade", reason: "Nique Clifford trade with OKC", usedOn: "", expires: "2027-11-08", original: 3_263_400, available: 3_263_400 }]);
    expect(p.summary).toMatchObject({ hardCap: "first_apron", activeRoster: active, deadMoney: 3_333_333, capHold: 3_881_582, apronTotal: active + 3_333_333 + 2_600_000 });
  });

  it("gives the same rows when the columns are reordered and a new one is added", () => {
    const shuffled = ["Guaranteed", "Cash Paid", "Incentives Unlikely", "Type", "Base Salary", "Pos", "Cap Hit Pct League Cap", "Cap Hit Cap Hit", "Age", "Trade Bonus Proration", "Incentives Likely"];
    const a = parseTeamPage(fullPage(TODAY));
    const b = parseTeamPage(fullPage(shuffled));
    expect(b.problems).toEqual([]);
    expect(b.active).toEqual(a.active);
  });

  it("counts a draft pick's cap hold, which has no player behind it", () => {
    const p = parseTeamPage(fullPage(TODAY));
    expect(p.holds.map((h) => [h.name, h.cap, h.rights])).toEqual([["Russell Westbrook", 2_449_421, "Non-Bird"], ["2027 Round 1 Pick", 1_432_161, ""]]);
  });

  it("refuses a reading that does not add up to the page's own total", () => {
    // A row the reader lost, here by leaving it off the page: the rows no
    // longer sum to "Active Roster", and the page is not used.
    const p = parseTeamPage(fullPage(TODAY, { dropLast: true }));
    expect(p.problems.join(" ")).toMatch(/Active Roster: rows add to 94,439,380, the page says 96,410,179/);
  });

  it("says which column is missing when one is renamed", () => {
    const renamed = TODAY.map((h) => (h === "Incentives Unlikely" ? "Bonuses (NLTBE)" : h));
    const p = parseTeamPage(fullPage(renamed, { was: { "Bonuses (NLTBE)": "Incentives Unlikely" } }));
    expect(p.problems.join(" ")).toMatch(/active table has no column for: unlikely/);
  });

  it("a team with no cap holds prints no row for them, and that is a zero", () => {
    const p = parseTeamPage(fullPage(TODAY, { holds: false }));
    expect(p.problems).toEqual([]);
    expect(p.holds).toEqual([]);
  });
});

// Boston's and Indiana's pages came back on Dec 7 in a short rendering: a
// rank, a name and a cap hit, with the older page's totals ("Cap Maximum
// Summary", "Total Allocations" three times over).
describe("the short rendering", () => {
  const list = (rows: [string, number][]) =>
    `<table><thead><tr><th>RK</th><th>Player</th><th>CAP HIT</th></tr></thead><tbody>${rows.map(([n, c], i) => `<tr><td>${i + 1}</td><td><a href="${U}">${n}</a> (PF, 28)</td><td>${money(c)}</td></tr>`).join("")}</tbody></table>`;
  const page = (first: [string, number][], second: [string, number][]) => `<html><body>
    ${list(first)}${list(second)}
    <table><tbody>
      <tr><td>Cap Maximum Summary</td><td></td></tr>
      <tr><td>Cap Maximum</td><td>$164,961,000</td></tr>
      <tr><td>Active Roster</td><td>$112,582,946</td></tr>
      <tr><td>Cap Hold</td><td>$4,634,537</td></tr>
      <tr><td>Total Allocations</td><td>$117,217,483</td></tr>
      <tr><td>1st Apron Summary</td><td></td></tr>
      <tr><td>1st Apron Maximum This team is currently hard-capped at the first apron.</td><td>$209,015,000</td></tr>
      <tr><td>Total Allocations</td><td>$112,582,946</td></tr>
      <tr><td>2nd Apron Summary</td><td></td></tr>
      <tr><td>Total Allocations</td><td>$999</td></tr>
    </tbody></table></body></html>`;
  const roster: [string, number][] = [["Jayson Tatum", 58_456_566], ["Paul George", 54_126_380]];
  const holds: [string, number][] = [["Torrey Craig", 2_449_421], ["Max Shulga", 2_185_116]];

  it("is read as cap hits, with each total taken from its own block", () => {
    const p = parseTeamPage(page(roster, holds));
    expect(p.problems).toEqual([]);
    expect(p.detail).toBe("caps");
    expect(p.active.map((r) => [r.name, r.pos, r.cap])).toEqual([["Jayson Tatum", "PF", 58_456_566], ["Paul George", "PF", 54_126_380]]);
    expect(p.summary).toMatchObject({ hardCap: "first_apron", activeRoster: 112_582_946, capHold: 4_634_537, capTotal: 117_217_483, apronTotal: 112_582_946 });
  });

  it("tells the roster from the cap holds by which total each list adds up to, not by which comes first", () => {
    const p = parseTeamPage(page(holds, roster));
    expect(p.problems).toEqual([]);
    expect(p.active.map((r) => r.name)).toEqual(["Jayson Tatum", "Paul George"]);
    expect(p.holds.map((r) => r.name)).toEqual(["Torrey Craig", "Max Shulga"]);
  });
});
