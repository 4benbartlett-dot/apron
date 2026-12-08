import { describe, it, expect } from "vitest";
import { parseApronTracker } from "../../../packages/data/scripts/parse-apron-tracker.mjs";
import { TEAM_IDS, teamMeta } from "@/lib/league";

// The apron tracker is the outside check on all thirty teams at once. Its
// reader has been rewritten for the same reason each time: it assumed where
// things were. It now reads the table by column name, names each team from
// the link in its row, and holds the reading to a check the table itself
// supplies: a team's apron salary plus its room under an apron is the
// apron's line, and that is one number for the whole league.

const FIRST = 209_015_000;
const SECOND = 221_686_000;
const U = "https://www.spotrac.com/x";
const money = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US");
/** A salary for each team, in order, so every team's row is different. */
const salaryOf = (i: number) => 160_000_000 + i * 2_222_222;

type Opts = { order?: string[]; hardCapped?: Record<string, string>; wrongRoom?: string; skip?: string; named?: "link" | "code" };
function page(opts: Opts = {}) {
  const order = opts.order ?? ["Rank", "Team", "Record", "1st Apron Space", "2nd Apron Space", "Total Apron", "Hard Cap", "Apron Status", "Players"];
  const rows = TEAM_IDS.filter((t) => t !== opts.skip).map((t, i) => {
    const total = salaryOf(i);
    const name = teamMeta(t).name; // "Denver Nuggets"
    const nick = name.split(" ").slice(1).join(" ");
    const cell: Record<string, string> = {
      Rank: `<td>${i + 1}</td>`,
      Team:
        opts.named === "code"
          ? `<td><span>${nick}</span> <span>${t}</span> <span>Under Aprons</span></td>`
          : `<td><a href="${U}" title="${name}"><span>${nick}</span> <span>${t}</span> <span>Under Aprons</span></a></td>`,
      Record: "<td>12-9</td>",
      "1st Apron Space": `<td>${money(FIRST - total - (opts.wrongRoom === t ? 1_000_000 : 0))}</td>`,
      "2nd Apron Space": `<td>${money(SECOND - total)}</td>`,
      "Total Apron": `<td>${money(total)}</td>`,
      "Hard Cap": `<td>${opts.hardCapped?.[t] ?? "-"}</td>`,
      "Apron Status": "<td>Under Aprons</td>",
      Players: "<td>15</td>",
    };
    return `<tr>${order.map((h) => cell[h]).join("")}</tr>` + (i === 9 ? `<tr class="ad"><td colspan="9"></td></tr>` : "");
  });
  return `<html><body><table><thead><tr>${order.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></body></html>`;
}

describe("Spotrac's apron tracker", () => {
  it("reads all thirty teams and both apron lines", () => {
    const p = parseApronTracker(page({ hardCapped: { MEM: "1st Apron", GSW: "2nd Apron" } }));
    expect(p.problems).toEqual([]);
    expect(Object.keys(p.byTeam).sort()).toEqual([...TEAM_IDS].sort());
    expect(p.lines).toEqual({ firstApron: FIRST, secondApron: SECOND });
    TEAM_IDS.forEach((t, i) => expect(p.byTeam[t]!.apronSalary, t).toBe(salaryOf(i)));
    expect(p.byTeam.MEM).toMatchObject({ firstApronHardCapped: true, secondApronHardCapped: false });
    expect(p.byTeam.GSW).toMatchObject({ firstApronHardCapped: false, secondApronHardCapped: true });
    expect(p.byTeam.DEN).toMatchObject({ firstApronHardCapped: false, secondApronHardCapped: false });
  });

  it("gives the same reading when the columns are reordered", () => {
    const order = ["Players", "Total Apron", "Team", "Hard Cap", "2nd Apron Space", "Rank", "1st Apron Space", "Record", "Apron Status"];
    expect(parseApronTracker(page({ order }))).toEqual(parseApronTracker(page()));
  });

  it("names a team from its link, and from its code where there is no link", () => {
    const p = parseApronTracker(page({ named: "code" }));
    expect(p.problems).toEqual([]);
    expect(Object.keys(p.byTeam)).toHaveLength(30);
  });

  it("refuses a table whose rows do not all give the same apron line", () => {
    // One team's room is a million off: a column read wrong looks like this
    // for every row, and a typo on the page looks like it for one.
    const p = parseApronTracker(page({ wrongRoom: "DEN" }));
    expect(p.problems.join(" ")).toMatch(/one first-apron line for every team; 29 teams make it 209,015,000, but DEN at 208,015,000/);
  });

  it("refuses a table with a team missing, and says which", () => {
    const p = parseApronTracker(page({ skip: "UTA" }));
    expect(p.problems.join(" ")).toMatch(/29 of 30 teams read; missing UTA/);
  });

  it("says which column is missing when one is renamed", () => {
    const order = ["Rank", "Team", "Record", "1st Apron Space", "2nd Apron Space", "Apron Total", "Hard Cap"];
    const p = parseApronTracker(`<html><body><table><thead><tr>${order.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody><tr><td>1</td></tr></tbody></table></body></html>`);
    expect(p.problems.join(" ")).toMatch(/no table with a "Total Apron" column/);
  });
});
