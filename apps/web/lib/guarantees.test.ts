import { describe, expect, it } from "vitest";
import { GUARANTEES, GUARANTEES_NOT_APPLIED, TRANSACTIONS, UPCOMING_DEADLINES } from "@apron/data";
import { outgoingTradeSalary, seasonGuaranteedFrom, type Contract } from "@apron/cba-engine";
import { BASE_CONTRACTS, C, CALENDAR, IN_SEASON, SIM_DATE, YEAR, computeWaive, currentSalary, isOpenOn, isOption, normName, spotracKey } from "@/lib/league";
import { feedIso } from "@/lib/feedDate";
import { ruleOnBaseTrade } from "@/lib/verdict";
import { mdyIso } from "@/lib/upcoming";

// Until Dec 26, 2026 the sheet read all but a dozen seasons as fully
// guaranteed. Waiving Zion Williamson on the board cost New Orleans $87
// million, and his 2027-28 isn't guaranteed. Detroit could match all $16
// million of Duncan Robinson's salary in a December trade, when only what he
// has earned counts.

const active = new Map(BASE_CONTRACTS.filter((c) => !c.deadMoney).map((c) => [normName(c.playerName), c]));
const him = (name: string) => active.get(normName(name))!;
const season = (name: string, y: string) => him(name)?.years.find((x) => x.leagueYear === y);
const now = (c: Contract) => c.years.find((y) => y.leagueYear === YEAR);
const BEFORE_LOCK = IN_SEASON && SIM_DATE < seasonGuaranteedFrom(CALENDAR);

// Hoops Rumors, "2026/27 Non-Guaranteed Contracts By Team", updated Dec 24, 2026.
const LISTED = [
  "Mouhamed Gueye", "Craig Porter Jr.", "Duncan Robinson", "Tolu Smith III", "Georges Niang", "Charles Bassey", "Brandon Williams",
  "Isaiah Crawford", "Jae'Sean Tate", "Blake Wesley", "Myron Gardner", "Trey Lyles", "Trendon Watford", "James Wiseman",
  "Kevin Porter Jr.", "Jamal Cain", "Jabari Walker", "Jamaree Bouyea", "Micah Potter", "Gabe Vincent", "Mo Bamba", "Cam Thomas",
  "Justin Champagnie", "Anthony Gill",
];
const LIST_DATE = "2026-12-24";

describe("the seasons that aren't fully guaranteed", () => {
  it("this season's are the published list, name by name, and whoever has signed since", () => {
    const marked = [...active.values()].filter((c) => { const y = now(c); return y && isOpenOn(c, y, LIST_DATE); }).map((c) => c.playerName);
    const since = new Set(TRANSACTIONS.filter((t) => (t.type === "Signing" || t.type === "Re-sign") && (feedIso(t.date) ?? "") >= LIST_DATE).map((t) => normName(t.player)));
    const listed = new Set(LISTED.map(normName));
    expect(marked.filter((n) => !listed.has(normName(n)) && !since.has(normName(n)))).toEqual([]);
    expect(LISTED.filter((n) => active.has(normName(n)) && !marked.includes(him(n).playerName))).toEqual([]);
  });

  it("every guarantee date the tracker lists is on the sheet, or has a reason not to be", () => {
    const excused = new Set(GUARANTEES_NOT_APPLIED.map((g) => `${spotracKey(g.player)}|${g.season}`));
    const missing = UPCOMING_DEADLINES.filter((r) => r.kind === "GUARANTEED" && mdyIso(r.date) >= SIM_DATE).flatMap((r) => {
      const y = active.get(spotracKey(r.player))?.years.find((x) => x.leagueYear === r.season);
      return !y || y.guarantee !== "full" || excused.has(`${spotracKey(r.player)}|${r.season}`) ? [] : [`${r.player} ${r.season}`];
    });
    expect(missing).toEqual([]);
  });

  it("every entry is on the sheet, for less than the season pays", () => {
    for (const g of GUARANTEES) {
      const y = season(g.player, g.season);
      if (!active.has(normName(g.player))) continue; // waived since
      expect(y, `${g.player} ${g.season}`).toBeDefined();
      expect(y!.guaranteed, g.player).toBe(g.guaranteed);
      expect(g.guaranteed, g.player).toBeLessThan(y!.pays ?? y!.salary);
      expect(y!.guarantee, g.player).not.toBe("full");
      // One nobody has picked up is owed nothing, so it needs no entry.
      expect(y!.guarantee, g.player).not.toBe("team_option");
    }
  });

  it("nobody left off is marked", () => {
    for (const g of GUARANTEES_NOT_APPLIED) {
      const y = season(g.player, g.season);
      if (y) expect(y.guarantee, g.player).toBe("full");
    }
  });

  // Art. II §4(i): the share of a season that is protected can't be more than
  // the share of the one before it. Shamet's last two are the same share of
  // his salaries as filed; the sheet splits those two seasons $70,833
  // differently, which is the half point allowed here.
  it("the guaranteed share never rises from one season to the next", () => {
    for (const c of active.values()) {
      const ahead = c.years.filter((y) => y.leagueYear >= YEAR && y.salary > 0 && y.guarantee !== "team_option");
      const share = ahead.map((y) => (y.guaranteed ?? (y.guarantee === "non_guaranteed" ? 0 : y.salary)) / (y.pays ?? y.salary));
      for (let i = 1; i < share.length; i++) expect(share[i]!, `${c.playerName} ${ahead[i]!.leagueYear}`).toBeLessThanOrEqual(share[i - 1]! + 0.006);
    }
  });
});

describe("what waiving one costs", () => {
  const owes = (name: string) => Object.fromEntries(computeWaive(him(name)).straightYears.map((y) => [y.leagueYear, y.salary]));

  it("Zion Williamson: this season, and nothing for the next", () => {
    expect(owes("Zion Williamson")).toEqual({ "2026-27": 42_166_510 });
  });

  it("Dennis Schröder: this season and $4.35 million of the next", () => {
    expect(owes("Dennis Schröder")).toEqual({ "2026-27": 14_809_200, "2027-28": 4_350_000 });
  });

  it("Duncan Robinson: what he has earned until January 7, and all of it after", () => {
    const w = computeWaive(him("Duncan Robinson"));
    if (!BEFORE_LOCK) return expect(w.guaranteedTotal).toBe(15_992_957);
    expect(w.open).toMatchObject({ guaranteed: 2_000_000, earned: true, lastDay: "2027-01-07" });
    expect(w.guaranteedTotal).toBe(Math.round((15_992_957 / 174) * w.open!.days));
  });

  it("Georges Niang: the $1,838,009 he was guaranteed, until he has earned more at his own minimum", () => {
    if (!BEFORE_LOCK || !him("Georges Niang")) return;
    const w = computeWaive(him("Georges Niang"));
    expect(w.guaranteedTotal).toBe(Math.max(1_838_009, Math.round((3_876_529 / 174) * w.open!.days)));
    expect(w.open!.lastDay).toBe("2027-01-07");
    // His contract counts $2,449,421, and no waiver charges more than that.
    expect(w.guaranteedTotal).toBeLessThanOrEqual(currentSalary(him("Georges Niang")));
  });

  it("a player option with nothing guaranteed is owed nothing", () => {
    expect(owes("Dorian Finney-Smith")).toEqual({ "2026-27": 14_196_974 });
  });
});

// Art. VII §3(b)(2): a trade bonus lands on each season "in proportion to the
// percentage of Base Compensation ... protected for lack of skill". The
// sheet put $861,974 on all three of his and then moved 2027-28's on to
// 2028-29, which read $15,058,948.
it("Dorian Finney-Smith's trade bonus is all on the one season that is guaranteed", () => {
  expect(him("Dorian Finney-Smith").years.filter((y) => y.leagueYear >= YEAR).map((y) => y.salary)).toEqual([14_196_974, 13_335_000, 13_335_000]);
});

describe("what one counts for in a trade", () => {
  const robinson = him("Duncan Robinson");

  it("Duncan Robinson counts for what he has earned in December and for all of it from January 8", () => {
    expect(outgoingTradeSalary(robinson, C, "2026-12-26")).toBeLessThan(6_500_000);
    expect(outgoingTradeSalary(robinson, C, "2026-12-26")).toBeGreaterThan(6_000_000);
    expect(outgoingTradeSalary(robinson, C, "2027-01-08")).toBe(15_992_957);
  });

  it("a one-for-one his whole salary would match is blocked in December and says why", () => {
    const near = [...active.values()].filter(
      (c) => c.teamId !== "DET" && !c.restriction && !c.vetoReason && !c.tradeKickerPct && Math.abs(currentSalary(c) - 15_992_957) < 1_500_000,
    );
    const on = (c: Contract, date: string) =>
      ruleOnBaseTrade({
        teams: ["DET", c.teamId],
        players: [{ playerId: robinson.playerId, from: "DET", to: c.teamId }, { playerId: c.playerId, from: c.teamId, to: "DET" }],
        picks: [],
        date,
      }).verdict;
    const only = near.filter((c) => on(c, CALENDAR.tradeDeadline).legal && !on(c, "2026-12-26").legal);
    expect(only.length).toBeGreaterThan(0);
    const why = on(only[0]!, "2026-12-26").violations.map((v) => v.reason).join(" ");
    expect(why).toMatch(/Duncan Robinson counts for \$6\.\d\dM of his \$15\.99M: the rest isn't guaranteed yet/);
  });
});

it("the note names the contract's own date when it comes before January 8", () => {
  const watford = him("Trendon Watford");
  if (!watford || watford.teamId !== "NOP" || SIM_DATE >= "2026-12-30") return;
  const back = [...active.values()].find((c) => c.teamId === "DET" && !c.restriction && currentSalary(c) > 9_000_000)!;
  const v = ruleOnBaseTrade({
    teams: ["NOP", "DET"],
    players: [{ playerId: watford.playerId, from: "NOP", to: "DET" }, { playerId: back.playerId, from: "DET", to: "NOP" }],
    picks: [],
    date: "2026-12-26",
  }).verdict;
  expect(v.teams.find((t) => t.teamId === "NOP")!.notGuaranteed).toEqual([expect.objectContaining({ name: "Trendon Watford", fullFrom: "2026-12-30" })]);
  expect(v.violations[0]!.reason).toContain("from Dec. 30, 2026 all of it would count");
});

it("an option on the list keeps its holder", () => {
  for (const g of GUARANTEES) {
    const y = season(g.player, g.season);
    if (y && isOption(y)) expect(y.guarantee, g.player).toBe("player_option");
  }
});
