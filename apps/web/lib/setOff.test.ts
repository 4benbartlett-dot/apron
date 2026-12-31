import { describe, it, expect } from "vitest";
import { AMENDED_CONTRACTS, DATA_AS_OF, SET_OFFS, SET_OFFS_NOT_APPLIED } from "@apron/data";
import { salaryForYear, setOff } from "@apron/cba-engine";
import { BASE_CONTRACTS, C, CALENDAR, SET_OFF_LEDGER, YEAR, deadMoneyOf, normName } from "@/lib/league";
import pages from "../../../packages/data/src/external-roster-check.json";

// Milwaukee waived Damian Lillard in July 2025 and stretched $112.6 million
// over five seasons, $22,516,603 each. He signed with Portland for
// $14,104,000. The sheet charged Milwaukee the full figure for a year after
// Spotrac's page dropped to $21,311,053, and the comparison named the
// $1,205,550 between them as "a set-off ... this sheet does not model".
//
// It is half of what he earns above the one-year minimum (Art. XXVII §1(a)),
// spread across the stretch (§5(a)), applied after the regular season it was
// earned in (Bobby Marks, ESPN, Jul 17, 2025).

const dead = (team: string, name: string) => deadMoneyOf(BASE_CONTRACTS, team).find((c) => c.playerName === name);
const line = (player: string, season: string) => SET_OFF_LEDGER.find((l) => l.player === player && l.season === season)!;
const theirDead = (team: string, name: string) =>
  (pages.byTeam as Record<string, { dead: { name: string; cap: number }[] }>)[team]!.dead.find((d) => d.name === name)?.cap;

describe("right of set-off on the sheet", () => {
  it("takes last season's set-off off every stretched season of Lillard's charge", () => {
    const l = line("Damian Lillard", "2025-26");
    expect(l.amount).toBe(6_027_753);
    expect(l.perYear).toBe(1_205_551);
    expect(l.applied).toBe(true);
    const lillard = dead("MIL", "Damian Lillard")!;
    for (const y of lillard.years.filter((x) => x.leagueYear >= YEAR)) expect(y.salary, y.leagueYear).toBe(22_516_603 - 1_205_551);
    // Four seasons are left of the five.
    expect(lillard.years.filter((x) => x.leagueYear >= YEAR).length).toBe(4);
  });

  it("agrees with Spotrac's Milwaukee page to the dollar", () => {
    expect(theirDead("MIL", "Damian Lillard")).toBe(21_311_053);
    expect(Math.abs(salaryForYear(dead("MIL", "Damian Lillard")!, YEAR) - theirDead("MIL", "Damian Lillard")!)).toBeLessThanOrEqual(1);
  });

  it("holds this season's set-offs until the regular season is over", () => {
    const pending = SET_OFF_LEDGER.filter((l) => l.season === YEAR);
    expect(pending.map((l) => `${l.player} ${l.firstTeam} ${l.amount}`).sort()).toEqual(
      ["Damian Lillard MIL 5675153", "Kevin Porter Jr. MIL 123327"].sort(),
    );
    const over = DATA_AS_OF > CALENDAR.regularSeasonEnd;
    for (const l of pending) expect(l.applied, l.player).toBe(over);
    if (over) return;
    // Until then the charges stand as they were.
    expect(salaryForYear(dead("MIL", "Kevin Porter Jr.")!, YEAR)).toBe(5_390_700);
    expect(salaryForYear(dead("SAC", "DeMar DeRozan")!, YEAR)).toBe(3_333_333);
  });

  it("what is held adds up to the figures reported", () => {
    // Marks: Lillard's charge ends at "$20.2MM through '29/30".
    const lillard = 22_516_603 - line("Damian Lillard", "2025-26").perYear - line("Damian Lillard", "2026-27").perYear;
    expect(lillard).toBe(20_176_021);
    // Porter's is not stretched: all of it comes off this season's charge.
    expect(line("Kevin Porter Jr.", YEAR).perYear).toBe(line("Kevin Porter Jr.", YEAR).amount);
  });

  it("DeRozan earned less in Denver than the minimum Step 2 takes off, so Sacramento sets off nothing", () => {
    // Denver paid him 72 days before the Dec 28 buyout. While he was there the
    // ledger held $845,707 for Sacramento, worked out from his whole season.
    const paid = salaryForYear(dead("DEN", "DeMar DeRozan")!, YEAR);
    expect(paid).toBe(1_604_081);
    expect(setOff({ earned: paid, yearsOfServiceAtTermination: 17, stretchedOver: 3 }, C)).toMatchObject({ amount: 0, perYear: 0 });
    expect(SET_OFFS_NOT_APPLIED.some((e) => e.player === "DeMar DeRozan" && e.firstTeam === "SAC")).toBe(true);
    // If he signs somewhere else this season, that pay is added to Denver's.
    const elsewhere = BASE_CONTRACTS.find((c) => !c.deadMoney && c.playerName === "DeMar DeRozan");
    expect(elsewhere, "DeRozan has signed: add his new pay to Denver's and redo the set-off").toBeUndefined();
  });

  it("a held set-off still has the contract it was computed from", () => {
    // Porter's Orlando deal is not guaranteed until Jan. 10. If he is waived,
    // he earns less than the entry says and it has to be redone.
    for (const e of SET_OFFS.filter((x) => x.season === YEAR)) {
      const live = BASE_CONTRACTS.find((c) => !c.deadMoney && !c.twoWay && c.teamId === e.subsequentTeam && normName(c.playerName) === normName(e.player));
      expect(live, `${e.player} is no longer under contract with ${e.subsequentTeam}`).toBeDefined();
    }
  });

  it("every waived player another team is paying is either set off or listed with the reason he is not", () => {
    // A two-way pays less than the minimum, so it can never set anything off.
    const accounted = new Set([...SET_OFFS, ...SET_OFFS_NOT_APPLIED].map((e) => `${normName(e.player)}|${e.firstTeam}`));
    const open: string[] = [];
    // Nobody waived Gary Trent Jr.: his dead money is what the league left on
    // the Bucks' books when it cut his contract short.
    const cutShort = new Set(AMENDED_CONTRACTS.map((a) => `${normName(a.person)}|${a.team}`));
    // A 10-day that ran out was never terminated, so there is nothing to set
    // off: the Clippers paid Blake Wesley's in October, before Indiana.
    for (const d of BASE_CONTRACTS.filter((c) => c.deadMoney && c.signedUsing !== "10-Day" && !cutShort.has(`${normName(c.playerName)}|${c.teamId}`) && c.years.some((y) => y.leagueYear >= YEAR && y.salary > 0))) {
      const paid = BASE_CONTRACTS.some(
        (c) => !c.deadMoney && !c.twoWay && normName(c.playerName) === normName(d.playerName) && salaryForYear(c, YEAR) > 0,
      );
      if (paid && !accounted.has(`${normName(d.playerName)}|${d.teamId}`)) open.push(`${d.playerName} (${d.teamId})`);
    }
    expect(open).toEqual([]);
  });

  it("every entry says why", () => {
    for (const e of [...SET_OFFS, ...SET_OFFS_NOT_APPLIED]) expect(e.why.length, e.player).toBeGreaterThan(60);
  });
});
