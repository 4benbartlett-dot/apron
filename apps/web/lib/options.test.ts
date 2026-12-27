import { describe, it, expect } from "vitest";
import { ROOKIES_2026, TRANSACTIONS, UPCOMING_DEADLINES } from "@apron/data";
import { BASE_CONTRACTS, YEAR, isOption, normName, onRookieScale, spotracKey } from "@/lib/league";
import { optionDue, upcomingDecisions } from "@/lib/upcoming";

// Until Dec 26, 2026 the sheet had 72 of next summer's options down as plain
// guaranteed seasons. The board then refused an extension that turns one down
// (Josh Hart's), and a waived player's team option was charged in full.

type Kind = "player" | "team" | "mutual";
const active = new Map(BASE_CONTRACTS.filter((c) => !c.deadMoney).map((c) => [normName(c.playerName), c]));
const season = (name: string, y: string) => active.get(normName(name))?.years.find((x) => x.leagueYear === y);
const every = [...active.values()].flatMap((c) => c.years.filter((y) => y.leagueYear > YEAR && isOption(y)).map((y) => ({ c, y })));

// Hoops Rumors, "2027 NBA Free Agents", as updated Dec 26, 2026: every option
// for 2027-28 it lists, with its salary.
const PLAYER_2027: [string, number][] = [
  ["Grayson Allen", 19_375_000],
  ["Giannis Antetokounmpo", 62_786_682],
  ["Bradley Beal", 6_746_040],
  ["Max Christie", 8_857_143],
  ["Anthony Davis", 62_786_682],
  ["Kevin Durant", 46_097_561],
  ["Paul George", 56_586_670],
  ["Rudy Gobert", 38_000_000],
  ["Jerami Grant", 36_413_790],
  ["Jalen Green", 36_000_000],
  ["Buddy Hield", 10_097_560],
  ["Jrue Holiday", 37_200_000],
  ["Al Horford", 7_163_100],
  ["Brandon Ingram", 41_904_762],
  ["Kyrie Irving", 42_416_562],
  ["LeBron James", 4_070_355],
  ["Ty Jerome", 9_659_100],
  ["Nikola Jokić", 62_841_702],
  ["Luke Kennard", 6_367_200],
  ["Jonathan Kuminga", 6_367_200],
  ["Damian Lillard", 14_104_000],
  ["Caleb Martin", 9_371_351],
  ["Bennedict Mathurin", 7_875_000],
  ["De'Anthony Melton", 6_367_200],
  ["Malik Monk", 21_582_451],
  ["Dejounte Murray", 30_751_504],
  ["Zeke Nnaji", 7_466_667],
  ["Bobby Portis", 15_597_074],
  ["Kristaps Porziņģis", 20_000_000],
  ["Julius Randle", 35_802_468],
  ["Ryan Rollins", 4_000_000],
  ["Collin Sexton", 9_834_300],
  ["Anfernee Simons", 6_300_000],
  ["Marcus Smart", 6_367_200],
  ["Klay Thompson", 5_880_000],
  ["Jarred Vanderbilt", 13_285_714],
];
const TEAM_2027: [string, number][] = [
  ["Santi Aldama", 17_007_043],
  ["Mo Bamba", 3_700_320],
  ["Tarik Biberovic", 3_000_000],
  ["Adem Bona", 2_486_995],
  ["Justin Champagnie", 3_005_085],
  ["Zach Collins", 8_500_000],
  ["Justin Edwards", 2_616_754],
  ["Kyle Filipowski", 3_000_000],
  ["Johnny Furphy", 2_486_995],
  ["Rui Hachimura", 14_000_000],
  ["Jaden Hardy", 6_000_000],
  ["Josh Hart", 22_375_280],
  ["Jaxson Hayes", 6_000_000],
  ["Jay Huff", 3_005_085],
  ["Bronny James", 2_486_995],
  ["Isaiah Joe", 11_323_006],
  ["Tre Jones", 8_000_000],
  ["Kevin Porter Jr.", 3_450_720],
  ["Scotty Pippen Jr.", 2_789_215],
  ["Tyler Kolek", 2_486_995],
  ["Vít Krejčí", 3_005_085],
  ["Tre Mann", 8_000_000],
  ["Bryce McGowens", 2_934_742],
  ["Josh Minott", 4_500_000],
  ["Ajay Mitchell", 2_850_000],
  ["Svi Mykhailiuk", 4_025_000],
  ["Josh Okogie", 6_000_000],
  ["Daeqwon Plowden", 2_664_401],
  ["Norman Powell", 22_575_000],
  ["Maxime Raynaud", 2_525_901],
  ["Day'Ron Sharpe", 10_000_000],
  ["Dru Smith", 2_934_742],
  ["Isaiah Stewart", 15_000_000],
  ["Adou Thiero", 2_525_901],
  ["Cam Thomas", 3_219_451],
  ["Tristan Vukcevic", 3_000_000],
  ["Jaylen Wells", 2_486_995],
  ["Jaylin Williams", 7_774_648],
];
const MUTUAL_2027: [string, number][] = [
  ["Keon Ellis", 9_000_000],
  ["Moritz Wagner", 9_450_000],
];

// Later options, from Basketball-Reference's contract table and the signing
// rows (Dec 26, 2026). Rookie scale contracts have their own test.
const LATER: [string, Kind, string[]][] = [
  ["2028-29", "mutual", ["Isaiah Hartenstein"]],
  ["2028-29", "player", ["Bam Adebayo", "Nickeil Alexander-Walker", "OG Anunoby", "Jalen Brunson", "Stephen Curry", "Luka Dončić", "Joel Embiid", "Dorian Finney-Smith", "Jordan Goodwin", "Aaron Gordon", "James Harden", "Kawhi Leonard", "Mitchell Robinson", "Gui Santos", "Myles Turner", "Derrick White", "Andrew Wiggins", "Patrick Williams"]],
  ["2028-29", "team", ["Ryan Conwell", "Ousmane Dieng", "Rasheer Fleming", "Kevin Huerter", "Sion James", "Wendell Carter Jr.", "Ryan Kalkbrenner", "Corey Kispert", "Luke Kornet", "Chaz Lanier", "T.J. McConnell", "Jordan Miller", "Noah Penda", "Tyrese Proctor", "Will Richard", "Emanuel Sharp", "Cam Spencer", "Aaron Wiggins", "Dylan Cardwell"]],
  ["2029-30", "mutual", ["Payton Pritchard"]],
  ["2029-30", "player", ["Devin Booker", "Mikal Bridges", "Quentin Grimes", "Herbert Jones", "Jaren Jackson Jr.", "Walker Kessler", "Sandro Mamukelashvili", "Austin Reaves", "Naz Reid", "Landry Shamet", "Jayson Tatum", "Peyton Watson", "Trae Young", "Alperen Şengün"]],
  ["2029-30", "team", ["Jaden Bradley", "Trevon Brazile", "Isaiah Crawford", "Mohamed Diawara", "Khalifa Diop", "Isaiah Evans", "Ron Harper Jr.", "Bogoljub Marković", "Baba Miller", "Kobe Sanders", "Jamal Shead", "Jalen Suggs", "Meleek Thomas", "Bruce Thornton", "Henri Veesaar", "Jordan Walsh"]],
  ["2030-31", "mutual", ["Pelle Larsson"]],
  ["2030-31", "player", ["Paolo Banchero", "Ayo Dosunmu", "Tari Eason", "Shai Gilgeous-Alexander", "Donovan Mitchell", "Karl-Anthony Towns"]],
  ["2031-32", "mutual", ["Brandin Podziemski"]],
  ["2031-32", "player", ["Victor Wembanyama"]],
];

describe("the options on the contract sheet", () => {
  it("2027-28 is the published list, name by name and to the dollar", () => {
    for (const [kind, list] of [["player", PLAYER_2027], ["team", TEAM_2027], ["mutual", MUTUAL_2027]] as const)
      for (const [name, salary] of list) expect(season(name, "2027-28"), name).toMatchObject({ guarantee: `${kind}_option`, salary });
    // Alijah Martin's is on the tracker, in his signing row and on
    // Basketball-Reference, and not on Hoops Rumors' list.
    const listed = new Set([...PLAYER_2027, ...TEAM_2027, ...MUTUAL_2027].map(([n]) => normName(n)).concat("alijah martin"));
    expect(every.filter(({ c, y }) => y.leagueYear === "2027-28" && !listed.has(normName(c.playerName))).map(({ c }) => c.playerName)).toEqual([]);
  });

  it("the later ones are there too, and no others", () => {
    for (const [y, kind, names] of LATER) for (const name of names) expect(season(name, y)?.guarantee, `${name} ${y}`).toBe(`${kind}_option`);
    const listed = new Set(LATER.flatMap(([y, , names]) => names.map((n) => `${normName(n)}|${y}`)));
    const extra = every.filter(({ c, y }) => y.leagueYear > "2027-28" && !listed.has(`${normName(c.playerName)}|${y.leagueYear}`) && !(onRookieScale(c) && y.guarantee === "team_option"));
    expect(extra.map(({ c, y }) => `${c.playerName} ${y.leagueYear}`)).toEqual([]);
  });

  // Art. XII §1: a contract's option covers one season past its stated term.
  // Only a rookie scale contract has two (Art. VIII §1(a)).
  it("an option is the last season of its contract", () => {
    for (const { c, y } of every) {
      const after = c.years.filter((x) => x.leagueYear > y.leagueYear);
      if (after.length === 0) continue;
      expect(onRookieScale(c) && after.length === 1 && after[0]!.guarantee === "team_option", `${c.playerName} ${y.leagueYear}`).toBe(true);
    }
  });

  // Seasons that aren't options are in guarantees.test.ts.
  it("a partly guaranteed option is guaranteed for less than its salary", () => {
    const partial = [...active.values()].flatMap((c) => c.years.filter((y) => isOption(y) && y.guaranteed != null).map((y) => ({ who: c.playerName, y })));
    expect(partial.map((p) => p.who).sort()).toEqual(["Alijah Martin", "Bradley Beal", "Buddy Hield", "Dorian Finney-Smith", "Kristaps Porziņģis", "Landry Shamet"]);
    for (const { who, y } of partial) expect(y.guaranteed!, who).toBeLessThan(y.salary);
  });

  it("an option in a player's signing row is on the sheet, with the holder it names", () => {
    const holder: Record<string, string> = { player: "player_option", club: "team_option", team: "team_option", mutual: "mutual_option" };
    const seen = new Set<string>();
    const off: string[] = [];
    for (const t of TRANSACTIONS) {
      const k = spotracKey(t.player);
      if ((t.type !== "Signing" && t.type !== "Re-sign") || seen.has(k)) continue;
      seen.add(k);
      const m = t.detail.match(/includes (\d{4}-\d{2}) (Player|Club|Team|Mutual) Option/i);
      const c = active.get(k);
      if (!m || !c) continue;
      if (c.years.find((y) => y.leagueYear === m[1])?.guarantee !== holder[m[2]!.toLowerCase()]) off.push(t.player);
    }
    // The row says player option. ESPN reported a mutual one.
    expect(off).toEqual(["Brandin Podziemski"]);
  });

  it("every option the tracker lists is on the sheet, or named here with the reason", () => {
    const words: Record<string, RegExp> = { PLAYER: /player_option/, CLUB: /team_option/ };
    const off = UPCOMING_DEADLINES.filter((r) => words[r.kind]).filter((r) => {
      const c = active.get(spotracKey(r.player));
      // The option's season, from the day it is due: June for the season
      // about to start, October for the one after it.
      const [month, , year] = r.date.split("/").map(Number);
      const start = year! + (month! >= 10 ? 1 : 0);
      const y = c?.years.find((x) => x.leagueYear === `${start}-${String((start + 1) % 100).padStart(2, "0")}`);
      return !y || !words[r.kind]!.test(y.guarantee);
    });
    expect(off.map((r) => r.player).sort()).toEqual([
      "Dalen Terry", // waived
      "Donovan Mitchell", // turned down as part of his extension
      "Herb Jones", // his option is on 2029-30 (NBA.com)
      "Karl-Anthony Towns", // turned down as part of his extension
      "Keon Ellis", // a mutual option (Hoops Rumors, Jul 1)
      "Micah Potter", // "2026-27", which was picked up in June
      "Orlando Robinson", // waived
      "Oso Ighodaro", // picked up as part of his extension
    ]);
  });
});

describe("the 2026 draft class", () => {
  // Exhibit B: what the fourth season is above the third, by pick.
  const FOURTH = [26.1, 26.2, 26.4, 26.5, 26.7, 26.8, 27.0, 27.2, 27.4, 27.5, 32.7, 37.8, 42.9, 48.1, 53.3, 53.4, 53.6, 53.8, 54.0, 54.2, 59.3, 64.5, 69.7, 74.9, 80.1, 80.3, 80.4, 80.5, 80.5, 80.5];
  const picks = ROOKIES_2026 as unknown as { playerName: string; round: number; pick: number }[];

  it("a first-round pick has two seasons and two team options, on the rookie scale", () => {
    const first = picks.filter((r) => r.round === 1);
    expect(first).toHaveLength(30);
    for (const r of first) {
      const ys = active.get(normName(r.playerName))!.years.filter((y) => y.leagueYear >= YEAR);
      expect(ys.map((y) => y.guarantee), r.playerName).toEqual(["full", "full", "team_option", "team_option"]);
      const [a, b, c, d] = ys.map((y) => y.salary) as [number, number, number, number];
      // 5% and then 10% above the first season, each rounded in the scale.
      expect(Math.abs(b - a * 1.05), r.playerName).toBeLessThan(600);
      expect(Math.abs(c - a * 1.1), r.playerName).toBeLessThan(600);
      expect(Math.abs(d - c * (1 + FOURTH[r.pick - 1]! / 100)), r.playerName).toBeLessThan(3);
    }
  });

  it("a deal under the second-round exception ends in a team option (Art. VII §6(k)(1))", () => {
    const rows = TRANSACTIONS.filter((t) => t.type === "Signing" && /via 2nd-round exception/i.test(t.detail)).map((t) => active.get(spotracKey(t.player)));
    expect(rows.filter(Boolean).length).toBeGreaterThan(8);
    for (const c of rows) if (c) expect(c.years.at(-1)?.guarantee, c.playerName).toBe("team_option");
  });
});

describe("when an option comes due", () => {
  it("June 29 before its season, and October 31 a season earlier on a rookie scale contract", () => {
    const due = (name: string, y: string) => optionDue(active.get(normName(name))!, season(name, y)!);
    expect(due("Josh Hart", "2027-28")).toBe("2027-06-29");
    // Oct 31, 2027 is a Sunday, so the deadline is the Monday (Art. VIII §1(a)).
    expect(due("AJ Dybantsa", "2028-29")).toBe("2027-11-01");
    expect(due("AJ Dybantsa", "2029-30")).toBe("2028-10-31");
    // Extended off his rookie deal: an ordinary player option.
    expect(due("Victor Wembanyama", "2031-32")).toBe("2031-06-29");
  });

  it("the deadlines page lists the option at its salary, and says what of it is guaranteed", () => {
    const row = (name: string) => upcomingDecisions().find((d) => normName(d.player) === normName(name) && /PLAYER|CLUB|MUTUAL/.test(d.kind));
    expect(row("Buddy Hield")).toMatchObject({ kind: "PLAYER", season: "2027-28", amount: 10_097_560, note: "Player option, $3,136,364 guaranteed" });
    expect(row("Keon Ellis")).toMatchObject({ kind: "MUTUAL", amount: 9_000_000 });
    expect(row("Kevin Durant")).toMatchObject({ kind: "PLAYER", amount: 46_097_561 });
    expect(row("Donovan Mitchell")).toBeUndefined();
  });
});
