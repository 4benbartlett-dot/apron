import { describe, it, expect } from "vitest";
import { datedOn, parseUpcoming } from "../../../packages/data/scripts/parse-upcoming.mjs";

// Spotrac's upcoming-decisions page, Dec 26, 2026: a table to a month, the
// weekday printed under each date and no year anywhere. The reader fitted to
// the old page matched nothing, and the file had sat at Oct 14.
const U = "https://www.spotrac.com/nba/player/_/id/1/x";
type Row = [date: string, day: string, player: string, team: string, type: string, details: string, small: string, amount: string];
const HEAD = ["Date", "Player", "Team", "Type", "Details", "Amount"];
const table = (rows: Row[], order = HEAD) =>
  `<table><thead><tr>${order.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
    .map(([date, day, player, team, type, details, small, amount]) => {
      const cell: Record<string, string> = {
        Date: `<td>${date}<small>${day}</small></td>`,
        Player: `<td><a href="${U}">${player}</a> <span>${date} · ${type} · ${team}</span></td>`,
        Team: `<td>${team}</td>`,
        Type: `<td>${type}</td>`,
        Details: `<td>${details}${small ? `<small>${small}</small>` : ""}</td>`,
        Amount: `<td>${amount}</td>`,
      };
      return `<tr>${order.map((h) => cell[h]).join("")}</tr>`;
    })
    .join("")}</tbody></table>`;

const DEC: Row[] = [["Dec 30", "Wed", "Trendon Watford", "NOP", "Guarantee Date", "2026-27 salary guarantee", "", "$2,845,883"]];
const JAN: Row[] = [["Jan 6", "Wed", "Giannis Antetokounmpo", "MIA", "Extension Eligible", "2026-27 extension eligible", "", "–"]];
const LATER: Row[] = [
  ["Jun 25", "Fri", "T.J. McConnell", "IND", "Guarantee Date", "2027-28 salary guarantee", "day of NBA Draft 2nd Round - TBD", "$11,800,000"],
  ["Oct 31", "Sun", "AJ Dybantsa", "WAS", "Team Option", "2028-29 team option", "", "$16,223,040"],
  ["Dec 22", "Wed", "Alex Caruso", "OKC", "Extension Eligible", "2027-28 extension eligible", "", "–"],
];
const page = (order = HEAD) => table(DEC, order) + table(JAN, order) + table(LATER, order);

describe("Spotrac's upcoming decisions, read by what the columns are called", () => {
  it("reads every row of every month, and gives each date its year", () => {
    const { rows, problems } = parseUpcoming(page(), "2026-12-26");
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { date: "12/30/2026", player: "Trendon Watford", team: "NOP", kind: "GUARANTEED", season: "2026-27", amount: 2_845_883, note: "Guaranteed" },
      { date: "1/6/2027", player: "Giannis Antetokounmpo", team: "MIA", kind: "EXTENSION ELIGIBLE", season: "2026-27", amount: 0, note: "Extension Eligible" },
      { date: "6/25/2027", player: "T.J. McConnell", team: "IND", kind: "GUARANTEED", season: "2027-28", amount: 11_800_000, note: "Guaranteed — day of NBA Draft 2nd Round - TBD" },
      { date: "10/31/2027", player: "AJ Dybantsa", team: "WAS", kind: "CLUB", season: "2028-29", amount: 16_223_040, note: "Club Option" },
      { date: "12/22/2027", player: "Alex Caruso", team: "OKC", kind: "EXTENSION ELIGIBLE", season: "2027-28", amount: 0, note: "Extension Eligible" },
    ]);
  });

  it("reads the same rows with the columns in another order", () => {
    expect(parseUpcoming(page([...HEAD].reverse()), "2026-12-26")).toEqual(parseUpcoming(page(), "2026-12-26"));
  });

  it("the weekday decides the year, and a date that fits neither is refused", () => {
    expect(datedOn("Dec 30Wed", "2026-12-26")).toBe("12/30/2026");
    expect(datedOn("Dec 30Thu", "2026-12-26")).toBe("12/30/2027");
    expect(datedOn("Dec 22Wed", "2026-12-26")).toBe("12/22/2027");
    expect(datedOn("Dec 30Mon", "2026-12-26")).toBeNull();
    expect(datedOn("Feb 30Tue", "2026-12-26")).toBeNull();
  });

  it("refuses a page it cannot find the table on, and names a row it cannot read", () => {
    expect(parseUpcoming("<table><thead><tr><th>Team</th></tr></thead><tbody><tr><td>DEN</td></tr></tbody></table>", "2026-12-26").problems).toHaveLength(1);
    const bad = parseUpcoming(table([["Jan 6", "Mon", "A Player", "MIA", "Team Option", "2027-28 team option", "", "$1"], ["Jan 6", "Wed", "B Player", "MIA", "Buyout", "2027-28 buyout", "", "$1"]]), "2026-12-26");
    expect(bad.rows).toEqual([]);
    expect(bad.problems).toEqual(['A Player: "Jan 6Mon" is not a day in the year after 2026-12-26', 'B Player: "Buyout" is not a decision this reader knows']);
  });
});
