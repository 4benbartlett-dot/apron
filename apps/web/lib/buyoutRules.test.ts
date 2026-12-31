import { describe, it, expect } from "vitest";
import { apronTeamSalary, spendingPower, tradeBonusOn, validateRegularSeasonWaiverSigning, validateTrade } from "@apron/cba-engine";
import { DATA_AS_OF, FEED_TEAM_STATE, PENDING_TRADES, TRANSACTIONS } from "@apron/data";
import {
  BASE_CONTRACTS,
  C,
  CALENDAR,
  SIM_DATE,
  TEAM_IDS,
  applyMove,
  currentSalary,
  exceptionClock,
  feedStateOf,
  freeAgentsOf,
  leagueData,
  mechanismReach,
  normName,
  rosterOf,
  sessionHardCapLevels,
  consumedFor,
  taxpayerMidLevelUses,
  type Move,
} from "@/lib/league";
import { allFreeAgents, boardReleases, freeAgentsWaivedOnBoard, signingBars } from "@/lib/released";
import { buyoutMarket } from "@/lib/buyout";
import { auditLedger } from "@/lib/ledgerAudit";
import { provisionForCheck } from "@/lib/provisions";
import { teamSeo } from "@/lib/seo";
import { feedIso, daysBetween } from "@/lib/feedDate";
import { latestNewsDay } from "@/lib/newsDay";
import pages from "../../../packages/data/src/external-roster-check.json";

// Dec 29, 2026: Golden State agreed to send Draymond Green to Washington, and
// everyone asked who could sign him if the Wizards bought him out. Houston was
// named. That day the board ruled Houston out, reading Marcus Smart's contract
// as the taxpayer mid-level, as it was reported on Jul 1. It isn't: it was filed
// on Jul 10, with the Rockets back under the first apron, and Art. VII §6(f)(5)
// says what it is until they go over.

const live = (name: string) => BASE_CONTRACTS.find((c) => normName(c.playerName) === normName(name) && !c.deadMoney)!;
const apronOf = (t: string) => apronTeamSalary(leagueData(BASE_CONTRACTS), t, C);
const bigRelease = (on = SIM_DATE) => ({ playerId: "x", playerName: "A veteran", priorTeam: "", terminated: { on, salary: 27_678_571 } });

describe("a team that has used its taxpayer mid-level", () => {
  const uses = taxpayerMidLevelUses();

  it("is on file with the player and the day, as the feed has him", () => {
    expect(Object.keys(uses).sort()).toEqual(["GSW", "MIN", "PHX"]);
    // Each finished over the first apron, as §6(f)(1) requires.
    for (const team of Object.keys(uses)) expect(apronOf(team), team).toBeGreaterThan(C.firstApron);
    for (const [team, u] of Object.entries(uses)) {
      const row = TRANSACTIONS.find((t) => t.type !== "Trade" && normName(t.player) === normName(u.player!) && feedIso(t.date) === u.on);
      expect(row?.detail, `${team}: ${u.player} on ${u.on}`).toMatch(new RegExp(`\\(${team}\\)`));
    }
    for (const [team, s] of Object.entries(FEED_TEAM_STATE)) expect(!!s.consumedTpmle, team).toBe(!!s.taxpayerMidLevel);
  });

  it("can't sign a player released from above the mid-level, at any payroll", () => {
    for (const team of Object.keys(uses)) {
      const [bar] = signingBars(bigRelease(), team, 0);
      expect(bar?.rule, team).toBe("taxpayer-mid-level-bar");
      expect(bar?.payroll, team).toBeUndefined();
    }
    // The engine's own row D check says the same.
    const v = validateRegularSeasonWaiverSigning(
      { teamApronSalaryBeforeSigning: C.firstApron - 9_000_000, signingSalary: 1_400_000, terminatedContractSalary: 27_678_571, terminatedDuringRegularSeason: true, usedTaxpayerMidLevel: true },
      C,
    );
    expect(v.legal).toBe(false);
  });

  it("can sign one who made less, or who was let go before the season", () => {
    expect(signingBars({ ...bigRelease(), terminated: { on: SIM_DATE, salary: C.nonTaxpayerMLE } }, "GSW", 0)).toEqual([]);
    expect(signingBars(bigRelease("2026-09-20"), "GSW", 0)).toEqual([]);
  });

  it("has no full mid-level and no bi-annual", () => {
    for (const team of Object.keys(uses)) {
      const ids = spendingPower(C.salaryCap + 20_000_000, C, { apronSalary: C.salaryCap + 20_000_000, ...exceptionClock([], team) }).mechanisms.map((m) => m.id);
      expect(ids, team).not.toContain("ntmle");
      expect(ids, team).not.toContain("bae");
    }
  });

  it("can take back what it sends plus $250,000 and no more, and the verdict names the rule", () => {
    const judge = (out: string, back: string, team: string, date: string | undefined = SIM_DATE) => {
      const a = live(out), b = live(back);
      return validateTrade(
        // As if Houston, well under the apron, had used it.
        { ...leagueData(BASE_CONTRACTS), taxpayerMidLevel: { HOU: { on: "2026-07-10", player: "Someone" } } },
        { teams: [a.teamId, b.teamId], players: [{ playerId: a.playerId, from: a.teamId, to: b.teamId }, { playerId: b.playerId, from: b.teamId, to: a.teamId }], date },
        C,
      );
    };
    // Someone Houston could have for one of its own under expanded matching.
    const rockets = rosterOf(BASE_CONTRACTS, "HOU").filter((c) => !c.restriction && !c.vetoReason && !c.noAggregate);
    const others = BASE_CONTRACTS.filter((c) => !c.deadMoney && c.teamId !== "HOU" && !c.restriction && !c.vetoReason && currentSalary(c) > 5_000_000 && apronOf(c.teamId) < C.firstApron - 15_000_000);
    let blocked = 0;
    for (const r of rockets)
      for (const o of others) {
        const gap = currentSalary(o) - currentSalary(r);
        if (gap <= 250_000 || gap > 2_000_000) continue;
        const v = judge(r.playerName, o.playerName, "HOU");
        const hit = v.violations.find((x) => x.teamId === "HOU" && x.ruleId === "salary_matching");
        expect(hit, `${r.playerName} for ${o.playerName}`).toBeDefined();
        expect(provisionForCheck(hit!)?.id).toBe("taxpayer-mid-level-bar");
        blocked++;
      }
    expect(blocked).toBeGreaterThan(5);
  });

  it("used in a session, it bars the moves after it and not the ones before", () => {
    const min = BASE_CONTRACTS[0]!;
    const sign = { kind: "sign", label: "s", playerId: "zz", playerName: "Someone", teamId: "ORL", salary: 6_000_000, years: 2, mechanism: "tpmle" } as Move;
    expect(taxpayerMidLevelUses([]).ORL).toBeUndefined();
    expect(taxpayerMidLevelUses([sign]).ORL?.on).toBe(SIM_DATE);
    expect(leagueData([min], []).taxpayerMidLevel?.ORL).toBeUndefined();
    expect(leagueData([min], [sign]).taxpayerMidLevel?.ORL).toBeDefined();
  });
});

// Art. VII §6(f)(5): "the Team will be deemed to have used the Taxpayer
// Mid-Level Salary Exception instead of the Non-Taxpayer Mid-Level Salary
// Exception for all purposes under this Article VII".
describe("a small contract signed with the full mid-level", () => {
  const big = BASE_CONTRACTS.filter((c) => c.teamId === "NYK" && !c.deadMoney).sort((a, b) => currentSalary(b) - currentSalary(a))[0]!;
  const take: Move = { kind: "trade", label: "t", players: [{ playerId: big.playerId, to: "HOU" }] };
  const back: Move = { kind: "trade", label: "t", players: [{ playerId: big.playerId, to: "NYK" }] };

  it("bars nothing while the team stays under the first apron, and leaves it the rest", () => {
    expect(FEED_TEAM_STATE.HOU!.midLevelWithinTaxpayer?.player).toBe("Marcus Smart");
    expect(apronOf("HOU")).toBeLessThan(C.firstApron);
    expect(taxpayerMidLevelUses().HOU).toBeUndefined();
    expect(signingBars(bigRelease(), "HOU", C.firstApron - 1)).toEqual([]);
    const of = (moves: Move[]) => spendingPower(C.salaryCap + 20_000_000, C, { apronSalary: C.salaryCap + 20_000_000, ...exceptionClock(moves, "HOU") }).mechanisms.map((m) => m.id);
    expect(of([])).toEqual(expect.arrayContaining(["ntmle", "bae"]));
    // It counts toward the taxpayer amount, and is all of it.
    expect(of([])).not.toContain("tpmle");
  });

  it("becomes the taxpayer mid-level once the team goes over, and stays that way", () => {
    for (const moves of [[take], [take, back]]) {
      expect(taxpayerMidLevelUses(moves).HOU?.player, `${moves.length} moves`).toBe("Marcus Smart");
      expect(signingBars(bigRelease(), "HOU", 0, moves)[0]?.rule).toBe("taxpayer-mid-level-bar");
      expect(consumedFor(moves, "HOU")).toMatchObject({ tpmle: 6_064_000 });
      expect(consumedFor(moves, "HOU").ntmle).toBeUndefined();
    }
  });
});

describe("a player waived on the board", () => {
  const green = live("Draymond Green");
  const trade: Move = { kind: "trade", label: "t", players: [{ playerId: green.playerId, to: "WAS" }, { playerId: live("Anthony Davis").playerId, to: "GSW" }] };
  const waive: Move = { kind: "waive", label: "w", playerId: green.playerId };
  const fa = () => freeAgentsWaivedOnBoard([trade, waive]).find((f) => f.playerId === green.playerId)!;

  it("is a free agent for the other teams, at what his contract paid, the trade bonus included", () => {
    expect(fa()).toMatchObject({ priorTeam: "WAS", hold: 0, terminated: { salary: currentSalary(green) + tradeBonusOn(green, C, SIM_DATE)!.thisSeason } });
    const cs = [trade, waive].reduce(applyMove, BASE_CONTRACTS);
    expect(allFreeAgents(cs, [trade, waive]).filter((f) => f.playerId === green.playerId)).toHaveLength(1);
    expect(allFreeAgents(BASE_CONTRACTS, [])).toEqual(freeAgentsOf(BASE_CONTRACTS));
  });

  it("can't go back to the team that traded him: Golden State, for two reasons", () => {
    const bars = signingBars(fa(), "GSW", 0, [trade, waive]);
    expect(bars.map((b) => b.rule).sort()).toEqual(["no-return", "taxpayer-mid-level-bar"]);
    // §8(h): the earlier of a year and the July 1 after his contract.
    expect(bars.find((b) => b.rule === "no-return")!.text).toMatch(/until Jul\. 1, 2027/);
    // The team that waived him outright can have him back; it owes no wait.
    expect(signingBars(fa(), "WAS", 0, [trade, waive])).toEqual([]);
    expect(signingBars(fa(), "WAS", 0, [trade, { ...waive, stretch: true } as Move]).map((b) => b.cite)).toEqual(["Art. VII §7(d)(6)(iii)(B)"]);
  });

  it("signed, he is on one roster, his old team keeps the charge, and the new one is capped", () => {
    const sign: Move = { kind: "sign", label: "s", playerId: green.playerId, playerName: green.playerName, teamId: "BOS", salary: C.minimumSalaries[10]!, years: 1, mechanism: "minimum", rowD: true } as Move;
    const moves = [trade, waive, sign];
    const rows = moves.reduce(applyMove, BASE_CONTRACTS).filter((c) => c.playerId === green.playerId);
    expect(rows.map((c) => `${c.teamId}${c.deadMoney ? " dead" : ""}`).sort()).toEqual(["BOS", "WAS dead"]);
    expect(boardReleases(moves)).toEqual([]);
    expect(Object.values(sessionHardCapLevels(moves).BOS ?? {})).toContain("first_apron");
    expect(auditLedger(moves).filter((i) => i.index === 2)).toEqual([]);
    // Take the waive back out and he is still a Wizard: the signing is off.
    expect(auditLedger([trade, sign]).find((i) => i.index === 1)?.text).toMatch(/under contract with Washington Wizards/);
  });
});

describe("a player his team can't have back", () => {
  it("DeRozan: not Denver, which bought him out, nor Sacramento, which stretched him", () => {
    const fa = freeAgentsOf(BASE_CONTRACTS).find((f) => f.playerName === "DeMar DeRozan");
    if (!fa) return; // signed somewhere since
    const barred = TEAM_IDS.flatMap((t) => signingBars(fa, t, 0).map((b) => `${t} ${b.cite} ${b.text.match(/until (\w+\. \d+, \d+)/)?.[1]}`));
    // A buyout is the later of a year from the day the contract ended and the
    // July 1 after it; a stretch is that July 1.
    expect(barred).toEqual(["DEN Art. VII §7(d)(5)(ii) Dec. 30, 2027", "SAC Art. VII §7(d)(6)(iii)(B) Jul. 1, 2027"]);
  });
});

describe("who can sign a player bought out of a big contract", () => {
  const m = buyoutMarket();
  it("puts every team in one list, and agrees with the bars the signing sheet uses", () => {
    const all = [...m.can, ...m.usedTaxpayer, ...m.over, ...m.tight].map((t) => t.team).sort();
    expect(all).toEqual([...TEAM_IDS].sort());
    for (const t of m.can) {
      expect(t.apron + Math.max(t.offer, m.minimumCharge), t.team).toBeLessThanOrEqual(C.firstApron + 1);
      expect(t.via, t.team).not.toMatch(/Taxpayer MLE/); // it needs the team to finish over the apron
    }
    for (const t of m.over) expect(t.room, t.team).toBeLessThan(0);
    for (const t of m.tight) expect(t.room, t.team).toBeLessThan(m.minimumCharge);
  });

  it("each team page answers it the same way", () => {
    const of = (id: string) => teamSeo(id).faq.find((f) => /bought out/.test(f.q))!.a;
    for (const t of m.can) expect(of(t.team), t.team).toMatch(/^Yes/);
    for (const t of m.usedTaxpayer) expect(of(t.team), t.team).toMatch(/taxpayer MLE, which rules that out/);
    for (const t of [...m.over, ...m.tight]) expect(of(t.team), t.team).toMatch(/^Not one released/);
  });
});

// Art. VII §6(f)(1): the taxpayer mid-level can be used "provided that the
// Team's Apron Team Salary immediately following the Team's use of such
// Exception exceeds the First Apron Level".
describe("the taxpayer mid-level is listed only where it can be used", () => {
  it("no team capped at the first apron is offered it", () => {
    const tp = { id: "tpmle", maxSalary: C.taxpayerMLE, hardCap: "second_apron" as const };
    expect(mechanismReach(tp, C.firstApron - 20_000_000, C.firstApron)).toBe(0);
    expect(mechanismReach(tp, C.firstApron - 1_000_000)).toBe(C.taxpayerMLE);
    for (const t of TEAM_IDS)
      if (feedStateOf(t).hardCap === C.firstApron) expect(teamSeo(t).mechanisms.map((x) => x.label), t).not.toContain("Taxpayer MLE");
  });
});

describe("a trade that is agreed and not official", () => {
  it("moves nobody, and says so on its card", () => {
    for (const p of PENDING_TRADES) {
      expect(p.rows.length, `${p.id}: the feed has no rows for it; take it out`).toBeGreaterThan(0);
      for (const r of p.rows) {
        expect(TRANSACTIONS.some((t) => t.type === "Trade" && t.player === r.player && t.date === r.date), r.player).toBe(false);
        const from = r.detail.match(/from [^(]*\(([A-Z]+)\)/)![1]!;
        expect(live(r.player).teamId, r.player).toBe(from);
      }
      const card = latestNewsDay()!.moves[0]!;
      expect(card.agreed?.status).toBe(p.status);
      expect(card.headline).toMatch(/agree to trade for/);
    }
  });

  it("has been looked at lately, and Spotrac's team pages still have everyone where he was", () => {
    // The pages follow the league's approval. The day they move a player, the
    // trade is done: take the entry out of pending-trades.json.
    for (const p of PENDING_TRADES) {
      expect(daysBetween(p.checked, DATA_AS_OF), `${p.id}: check whether it is official`).toBeLessThanOrEqual(2);
      for (const r of p.rows) {
        const from = r.detail.match(/from [^(]*\(([A-Z]+)\)/)![1]!;
        const page = (pages as unknown as { byTeam: Record<string, { active: { name: string }[] }> }).byTeam[from]!;
        expect(page.active.some((a) => normName(a.name) === normName(r.player)), `${r.player} has left Spotrac's ${from} page`).toBe(true);
      }
    }
  });
});

it("the calendar still has these rules in season", () => {
  // Row D is a regular-season rule; after it these tests describe nothing.
  expect(SIM_DATE >= CALENDAR.openingNight).toBe(true);
});
