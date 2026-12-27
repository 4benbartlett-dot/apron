import { describe, it, expect } from "vitest";
import { apronSalaryForYear, salaryForYear, tradeableOn, validateTrade, leaguePhaseOn } from "@apron/cba-engine";
import {
  BASE_CONTRACTS,
  C,
  CALENDAR,
  IN_SEASON,
  SIM_DATE,
  SIM_PHASE,
  TRADE_DEADLINE,
  YEAR,
  applyMove,
  deadMoneyOf,
  leagueData,
  rosterLimitOn,
  rosterOf,
  tpeLedger,
  tradeTiming,
  type Move,
} from "@/lib/league";
import { sanitizeMoves } from "@/lib/moveGuard";
import { ACQUIRED_PICKS, TRANSACTIONS } from "@apron/data";
import { buildTradeCard, cashAmount, parseLegs } from "@/lib/newsDay";

const dead = (team: string, name: string) => deadMoneyOf(BASE_CONTRACTS, team).find((c) => c.playerName === name);

/** `iso` plus `n` months, clamped to the month's last day: the test's own copy
 * of the CBA's "three (3) months following", so it checks the app's. */
function plusMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}
const later = (a: string, b: string) => (a > b ? a : b);

// The regular season makes contracts the offseason never did, each paid by the
// day. A waive ends the deal; it does not un-pay the days.
describe("contracts signed in season", () => {
  it("a waived rest-of-season minimum costs the days he was paid, to the dollar", () => {
    // Dalen Terry: two years, non-guaranteed (HoopsHype, Nov 4), 4 years of
    // service. Signed Nov 4, waived Nov 8, cleared waivers Nov 10: seven days
    // of $2,625,627 / 174. Spotrac's Thunder page carries $105,629 dead. The
    // sheet had him at $2,776,471 this season and $2,915,295 next, the last
    // contract on file for him, charged in full.
    const terry = dead("OKC", "Dalen Terry")!;
    expect(terry).toBeDefined();
    expect(salaryForYear(terry, YEAR)).toBe(Math.round((C.minimumSalaries[4]! * 7) / 174));
    expect(salaryForYear(terry, YEAR)).toBe(105_629);
    expect(salaryForYear(terry, "2027-28")).toBe(0);
    expect(rosterOf(BASE_CONTRACTS, "OKC").some((c) => c.playerName === "Dalen Terry")).toBe(false);
  });

  it("a 10-day that ran out stays on the books at all ten days", () => {
    const wesley = dead("LAC", "Blake Wesley")!;
    expect(wesley).toBeDefined();
    expect(salaryForYear(wesley, YEAR)).toBe(Math.round((C.minimumSalaries[2]! / 174) * 10));
  });
});

// The homepage replays real trades through the engine. When a team absorbs a
// player with no salary going back, the card names the exception it used, and
// where the ledger has recorded the use, that is the one it names.
describe("a real trade's card names the exception the team actually used", () => {
  it("Oklahoma City took Clifford into the Wiggins exception, not the larger Dort one", () => {
    const rows = TRANSACTIONS.filter((t) => t.player === "Nique Clifford" && t.type === "Trade" && t.date === "Nov 08, 2026");
    expect(rows.length).toBeGreaterThan(0);
    const card = buildTradeCard(rows, "2026-11-08")!;
    expect(card.legal).toBe(true);
    expect(card.docket!.find((d) => d.teamId === "OKC")!.tpeUse?.label).toBe("Aaron Wiggins TPE");
  });
});

// Dec 3, 2026: Phoenix sent Jalen Green and $3 million to New Orleans for
// Dejounte Murray, New Orleans' 2033 second and a 2032 second-round swap. The
// feed words a two-team row "Traded to A from B with X for Y", and both lists
// had been read as the return, so the card showed the two picks going each way
// and no cash at all.
describe("a two-team trade row has two lists, and they run opposite ways", () => {
  const leg = (detail: string) => parseLegs(detail).map((l) => `${l.from}>${l.to} ${l.kind} ${l.asset}`);

  it("what comes with the player goes his way, and what he was traded for goes back", () => {
    expect(leg("Traded to Phoenix (PHX) from New Orleans (NOP) with a 2032 2nd round pick and a 2033 2nd round pick for Jalen Green and $3 million")).toEqual([
      "NOP>PHX pick 2032 2nd round pick",
      "NOP>PHX pick 2033 2nd round pick",
      "PHX>NOP cash $3 million",
    ]);
    expect(leg("Traded to New Orleans (NOP) from Phoenix (PHX) with $3 million for Dejounte Murray, a 2032 2nd round pick and a 2033 2nd round pick")).toEqual([
      "PHX>NOP cash $3 million",
      "NOP>PHX pick 2032 2nd round pick",
      "NOP>PHX pick 2033 2nd round pick",
    ]);
  });

  it("the Aug 14 Schröder rows agree on who paid: Cleveland", () => {
    expect(leg("Traded to Charlotte (CHA) from Cleveland (CLE) with cash for Tre Mann")).toEqual(["CLE>CHA cash cash"]);
    expect(leg("Traded to Cleveland (CLE) from Charlotte (CHA) for Dennis Schröder and cash")).toEqual(["CLE>CHA cash cash"]);
  });

  it("a note in brackets with its own \"for\" does not end the list", () => {
    expect(
      leg("Traded to Memphis (MEM) from New Orleans (NOP) with Jordan Hawkins and a 2032 2nd round pick [MEM right to swap; most favorable of MEM, PHI and UTA for NOP] for AJ Johnson and Taj Gibson"),
    ).toEqual(["NOP>MEM pick 2032 2nd round pick [MEM right to swap; most favorable of MEM, PHI and UTA for NOP]"]);
  });

  it("reads a stated amount of cash, and none where the row says only cash", () => {
    expect(cashAmount("$3 million")).toBe(3_000_000);
    expect(cashAmount("$1,000,000")).toBe(1_000_000);
    expect(cashAmount("cash considerations")).toBe(0);
  });
});

describe("the Dec. 3 Green-Murray trade", () => {
  const rows = TRANSACTIONS.filter((t) => t.type === "Trade" && t.date === "Dec 03, 2026" && /\((NOP|PHX)\)/.test(t.detail));
  const on = (name: string) => BASE_CONTRACTS.find((c) => c.playerName === name && !c.deadMoney)!;

  it("moves each player at his filed salary", () => {
    expect([on("Jalen Green").teamId, salaryForYear(on("Jalen Green"), YEAR)]).toEqual(["NOP", 36_251_166]);
    expect([on("Dejounte Murray").teamId, salaryForYear(on("Dejounte Murray"), YEAR)]).toEqual(["PHX", 32_785_071]);
  });

  it("is legal, with the picks going to Phoenix and the cash to New Orleans", () => {
    const card = buildTradeCard(rows, "2026-12-03")!;
    expect(card.legal).toBe(true);
    const side = (t: string) => card.docket!.find((d) => d.teamId === t)!;
    const extras = (xs: { label: string; pick?: boolean }[]) => xs.filter((x) => x.pick).map((x) => x.label);
    expect(extras(side("PHX").gets)).toEqual(["2032 2nd round swap", "2033 2nd round pick"]);
    expect(extras(side("PHX").sends)).toEqual(["$3.0M cash"]);
    expect(extras(side("NOP").gets)).toEqual(["$3.0M cash"]);
    expect(extras(side("NOP").sends)).toEqual(["2032 2nd round swap", "2033 2nd round pick"]);
  });

  it("triggers two hard caps and moves neither team's line", () => {
    // New Orleans took back more than it sent (row E, first apron) and Phoenix
    // sent cash (row I, second apron). Each has carried that line since the
    // summer, so the card names the cap and says it is the one already there.
    const card = buildTradeCard(rows, "2026-12-03")!;
    const said = (t: string) => card.consequences!.filter((c) => c.team === t).map((c) => c.text).join(" | ");
    expect(card.consequences!.filter((c) => c.severity === "cap")).toEqual([]);
    expect(said("NOP")).toContain("the line they already carry from Bennedict Mathurin’s non-taxpayer mid-level");
    expect(said("PHX")).toContain("the line they already carry from Luke Kennard’s taxpayer mid-level");
  });

  it("measures each team's room with Murray's unlikely bonuses on the side he went to", () => {
    // $2,435,997 of them, which count toward the apron and not the cap. The
    // engine had left them in New Orleans: $2.8M of room there, $11.4M in Phoenix.
    const card = buildTradeCard(rows, "2026-12-03")!;
    const checks = card.checks!.map((c) => c.text).join(" | ");
    expect(checks).toContain("NOP stays $5.2M under the hard cap");
    expect(checks).toContain("PHX stays $8.9M under the hard cap");
  });

  it("puts New Orleans' 2033 second in Phoenix's hands", () => {
    expect(ACQUIRED_PICKS.find((p) => p.id === "NOP|2033|2")?.team).toBe("PHX");
  });
});

describe("the sim's day has a phase, and the rules that depend on it ask for it", () => {
  it("reads the phase off the one calendar", () => {
    expect(SIM_PHASE).toBe(leaguePhaseOn(SIM_DATE, CALENDAR));
    expect(IN_SEASON).toBe(SIM_DATE >= CALENDAR.openingNight && SIM_DATE <= CALENDAR.regularSeasonEnd);
    expect(TRADE_DEADLINE).toBe(CALENDAR.tradeDeadline);
    expect(tradeTiming("2026-08-01")).toBe("offseason");
    expect(tradeTiming("2026-11-09")).toBe("pre_dec15");
    expect(tradeTiming(TRADE_DEADLINE)).toBe("dec15_to_deadline");
    expect(tradeTiming("2027-03-01")).toBe("post_deadline");
  });

  it("carries fifteen standard contracts in season and twenty-one out of it", () => {
    expect(rosterLimitOn("2026-08-01")).toBe(21);
    expect(rosterLimitOn(CALENDAR.openingNight)).toBe(15);
    expect(rosterLimitOn("2027-04-11")).toBe(15);
    expect(rosterLimitOn("2027-04-12")).toBe(21);
  });

  it("an exception a board trade creates lasts a year from the trade, not until July 5", () => {
    const c = rosterOf(BASE_CONTRACTS, "OKC").filter((x) => !x.twoWay).sort((a, b) => salaryForYear(a, YEAR) - salaryForYear(b, YEAR))[0]!;
    const move: Move = { kind: "trade", label: "one player out, nothing back", players: [{ playerId: c.playerId, to: "UTA" }] };
    const minted = tpeLedger([move]).OKC!.find((s) => !s.preExisting)!;
    expect(minted.amount).toBe(salaryForYear(c, YEAR));
    expect(minted.expires).toBe(plusMonths(SIM_DATE, 12));
  });
});

// A session move used to write its freeze as bare text. `tradeableOn` reads an
// undated restriction as permanent, so a player signed on the board in
// November stayed frozen in deadline mode, three days after the CBA frees him.
describe("freezes a board move creates are dated like the feed's", () => {
  it("a free agent signed today waits for the later of Dec. 15 and three months", () => {
    const sign: Move = { kind: "sign", label: "Sign", playerId: "x-test-fa", playerName: "Test Free Agent", teamId: "UTA", salary: 2_625_627, mechanism: "minimum" };
    const c = applyMove(BASE_CONTRACTS, sign).find((x) => x.playerId === "x-test-fa")!;
    const from = later(CALENDAR.dec15, plusMonths(SIM_DATE, 3));
    expect(c.tradeableFrom).toBe(from);
    expect(c.restrictionCite).toBe("2023 CBA Art. VII §8(d)(ii)");
    expect(tradeableOn(c, SIM_DATE)).toBe(false);
    expect(tradeableOn(c, from)).toBe(true);
  });

  it("a player acquired in a board trade can be combined two months later", () => {
    const p = rosterOf(BASE_CONTRACTS, "OKC").find((x) => !x.twoWay)!;
    const c = applyMove(BASE_CONTRACTS, { kind: "trade", label: "t", players: [{ playerId: p.playerId, to: "UTA" }] }).find((x) => x.playerId === p.playerId)!;
    expect(c.teamId).toBe("UTA");
    expect(c.noAggregate).toBe(true);
    // Two months on, with the proviso in the same sentence of the agreement:
    // a player acquired on or before Dec. 16 can be combined again from the
    // day before the trade deadline (Art. VII §6(j)(4)(i)). This asserted a
    // bare two months and failed on Dec 11, 2026, when two months is Feb. 11,
    // the deadline, and the board rightly says Feb. 10.
    const twoMonths = plusMonths(SIM_DATE, 2);
    const eve = new Date(Date.parse(`${TRADE_DEADLINE}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
    const dec16 = `${Number(TRADE_DEADLINE.slice(0, 4)) - 1}-12-16`;
    expect(c.aggregateFrom).toBe(SIM_DATE <= dec16 && twoMonths > eve ? eve : twoMonths);
  });

  it("a matched offer sheet keeps the sheet's 5% raises, and the player a veto, not a freeze", () => {
    const m: Move = { kind: "sign", label: "Matched", playerId: "x-test-rfa", playerName: "Test Restricted", teamId: "UTA", salary: 20_000_000, years: 3, mechanism: "bird", matchedSheetFrom: "BKN" };
    expect(sanitizeMoves([m])).toHaveLength(1);
    const c = applyMove(BASE_CONTRACTS, m).find((x) => x.playerId === "x-test-rfa")!;
    expect(c.years.map((y) => y.salary)).toEqual([20_000_000, 21_000_000, 22_000_000]);
    expect(c.notTradeableTo).toBe("BKN");
    expect(c.notTradeableToUntil).toBe(plusMonths(SIM_DATE, 12));
    expect(c.vetoReason).toContain("Art. XI §5(j)");
    // Tradeable, with his consent, on his free-agent date.
    expect(c.tradeableFrom).toBe(later(CALENDAR.dec15, plusMonths(SIM_DATE, 3)));
  });

  it("an old save's matched sheet still loads, with the same 5% and a year that ends", () => {
    const legacy = { kind: "sign", label: "Matched", playerId: "x-test-rfa", playerName: "Test Restricted", teamId: "UTA", salary: 20_000_000, years: 2, mechanism: "bird", restrictionText: "matched offer sheet (not trade-eligible for one year)" };
    const [m] = sanitizeMoves([legacy]);
    expect(m).toBeDefined();
    const c = applyMove(BASE_CONTRACTS, m!).find((x) => x.playerId === "x-test-rfa")!;
    expect(c.years.map((y) => y.salary)).toEqual([20_000_000, 21_000_000]);
    expect(c.restriction).toBe("matched offer sheet (not trade-eligible for one year)");
    expect(c.tradeableFrom).toBe(plusMonths(SIM_DATE, 12));
  });
});

// The share card and the hard-cap replay hand the engine a date and no timing
// bucket. The engine now reads the bucket off the date, so a trade judged at
// the deadline is judged by the deadline's rule on every surface.
describe("a trade's timing follows its date", () => {
  it("validateTrade gives the same verdict with a date as with the date's bucket", () => {
    const lg = leagueData(BASE_CONTRACTS);
    const cheapest = (team: string, n: number) =>
      rosterOf(BASE_CONTRACTS, team)
        .filter((c) => !c.twoWay && tradeableOn(c, TRADE_DEADLINE))
        .sort((a, b) => salaryForYear(a, YEAR) - salaryForYear(b, YEAR))
        .slice(0, n);
    const players = [
      ...cheapest("SAC", 3).map((c) => ({ playerId: c.playerId, from: "SAC", to: "UTA" })),
      ...cheapest("UTA", 1).map((c) => ({ playerId: c.playerId, from: "UTA", to: "SAC" })),
    ];
    const rules = (t: Parameters<typeof validateTrade>[1]) => validateTrade(lg, t, C).violations.map((v) => v.ruleId).sort();
    for (const date of ["2026-11-09", TRADE_DEADLINE]) {
      expect(rules({ teams: ["SAC", "UTA"], players, date }), date).toEqual(rules({ teams: ["SAC", "UTA"], players, date, timing: tradeTiming(date) }));
    }
  });
});

// Sacramento signed Mason Plumlee on Nov. 11 and Chicago signed Orlando
// Robinson on Nov. 13. Spotrac wrote both as "Signed a Rest-of-Season
// contract with ...", with no term in front. The parser wanted "2 year
// Rest-of-Season" and skipped them: Plumlee stayed a free agent with a hold
// on Oklahoma City, Robinson was nowhere, and both teams were a player short.
describe("a rest-of-season signing with no term on the row", () => {
  const signed = (name: string) => BASE_CONTRACTS.find((c) => c.playerName === name && !c.deadMoney);
  const thisYear = (name: string) => signed(name)?.years.find((y) => y.leagueYear === YEAR);

  // On the roster Plumlee counted $2,139,724: the two-year figure a veteran's
  // one-year minimum counts at (Art. VII §3(f)), times 152 days left of 174
  // (Art. I §1(kk)(ii)). Sacramento waived him on Dec. 7, 29 days in, counting
  // the two on waivers. He was paid those days at his own ten-year minimum,
  // $646,088, and that is less than the two-year figure, so the league
  // reimburses none of it (Art. IV §6(h)) and all of it counts. Spotrac's
  // Kings page carries $646,088; 29 days of the two-year figure would be
  // $408,237.
  it("Plumlee's one-year minimum, waived after 29 days, leaves what he was paid at his own scale", () => {
    expect(signed("Mason Plumlee")).toBeUndefined();
    const plumlee = dead("SAC", "Mason Plumlee")!;
    expect(plumlee).toBeDefined();
    expect(plumlee.paidDays).toBe(29);
    expect(salaryForYear(plumlee, YEAR)).toBe(Math.round((C.minimumSalaries[10]! / 174) * 29));
    expect(salaryForYear(plumlee, YEAR)).toBe(646_088);
    // Spotrac's waiver row: $1,493,636 saved of the $2,139,724 he counted.
    expect(Math.round((C.minimumSalaries[2]! / 174) * 152) - salaryForYear(plumlee, YEAR)).toBe(1_493_636);
    expect(rosterOf(BASE_CONTRACTS, "SAC").some((c) => c.playerName === "Mason Plumlee")).toBe(false);
  });

  // Robinson's row had no term either, and was first booked as one season at
  // the two-year veteran figure, $2,111,570. It was two seasons (Michael
  // Scotto, HoopsHype, Nov 18: two years, $5.25 million, a team option on the
  // second), and a minimum deal longer than one season counts at the player's
  // own scale: his four-year minimum of $2,625,627 times 150 days of 174 is
  // the $2,263,472 Hoops Rumors and Spotrac both printed.
  //
  // Chicago waived him ten days later. The Bulls announced it the night of
  // Monday, Nov 23, after the 5 p.m. cutoff, so the waiver ran from Nov 24
  // and he was paid through Nov 26: 14 days, $211,257 (Hoops Rumors, Nov 23).
  // The feed row is re-dated to Nov 24 in feed-corrections.json; dated Nov 23
  // the sheet paid him 13 days and was $15,090 under Spotrac's Bulls page.
  it("Robinson's two-year minimum paid him 14 days before Chicago waived him", () => {
    expect(signed("Orlando Robinson")).toBeUndefined();
    const robinson = dead("CHI", "Orlando Robinson")!;
    expect(robinson).toBeDefined();
    expect(salaryForYear(robinson, YEAR)).toBe(Math.round((C.minimumSalaries[4]! * 14) / 174));
    expect(salaryForYear(robinson, YEAR)).toBe(211_257);
    // Spotrac's row for the waiver: $2,052,215 saved of a $2,263,472 hit.
    expect(Math.round((C.minimumSalaries[4]! / 174) * 150) - salaryForYear(robinson, YEAR)).toBe(2_052_215);
    expect(salaryForYear(robinson, "2027-28")).toBe(0);
    expect(rosterOf(BASE_CONTRACTS, "CHI").some((c) => c.playerName === "Orlando Robinson")).toBe(false);
  });

  // Sacramento filled its last roster spot with Gabe Vincent on Nov. 23: one
  // season, not guaranteed (Michael Scotto, HoopsHype, Nov 23; the Kings
  // announced it the same day). The same arithmetic as Plumlee, twelve days
  // later: 140 days left of 174.
  it("books Vincent in Sacramento on Nov. 23: one season, 140 days of the minimum", () => {
    const vincent = signed("Gabe Vincent")!;
    expect(vincent.teamId).toBe("SAC");
    expect(vincent.paidDays).toBe(140);
    expect(thisYear("Gabe Vincent")).toMatchObject({ salary: 1_970_799, guarantee: "non_guaranteed" });
    // A seven-year veteran on a one-year minimum counts at the two-year figure (Art. VII §3(f)).
    expect(thisYear("Gabe Vincent")!.salary).toBe(Math.round((C.minimumSalaries[2]! / 174) * 140));
    expect(vincent.years.filter((y) => y.leagueYear > YEAR)).toEqual([]);
  });

  // Orlando signed Kevin Porter Jr. on Wednesday, Nov. 25 (Hoops Rumors,
  // 10:08 pm; Spotrac's row says Nov. 26): two seasons, a team option on the
  // second. Two seasons count at his own scale, the six-year minimum, and
  // 138 days were left: $2,431,769, the figure Hoops Rumors and Spotrac both
  // print. A day later it would be $2,414,147.
  it("books Porter in Orlando on Nov. 25: two seasons, 138 days of his own minimum", () => {
    const porter = signed("Kevin Porter Jr.")!;
    expect(porter.teamId).toBe("ORL");
    expect(porter.paidDays).toBe(138);
    expect(thisYear("Kevin Porter Jr.")).toMatchObject({ salary: 2_431_769, guarantee: "partial", guaranteed: 350_000 });
    expect(thisYear("Kevin Porter Jr.")!.salary).toBe(Math.round((C.minimumSalaries[6]! / 174) * 138));
    const next = porter.years.filter((y) => y.leagueYear > YEAR);
    expect(next.map((y) => y.leagueYear)).toEqual(["2027-28"]);
    // Hoops Rumors: $3,450,720 for 2027-28.
    expect(Math.abs(next[0]!.salary - 3_450_720)).toBeLessThanOrEqual(1);
  });

  // Milwaukee waived Porter on Oct. 19 with his $5,390,700 option year
  // guaranteed. A player who signs again stops reading as released, and the
  // whole charge left Milwaukee's sheet the day he signed with Orlando;
  // dataIntegrity.test.ts caught it. The waiver row states the dead cap now.
  // "His guaranteed $5.4MM salary remained on Milwaukee's cap after he
  // cleared waivers" (Hoops Rumors, Nov 25). Milwaukee's set-off against
  // what Orlando pays him (Art. XXVII) comes off after the season:
  // setOff.test.ts.
  it("signing with Orlando does not take Porter's $5,390,700 off Milwaukee's books", () => {
    const owed = dead("MIL", "Kevin Porter Jr.")!;
    expect(owed).toBeDefined();
    expect(salaryForYear(owed, YEAR)).toBe(5_390_700);
  });

  // Utah signed Cam Thomas on Monday, Nov. 30, and waived Tony Bradley to
  // make the room; the Jazz announced both that day (Hoops Rumors, Nov 30,
  // 4:55 pm). Spotrac's row says Dec. 1 and calls him Cameron, which matched
  // nobody on the sheet until the two names were joined. Two seasons at the
  // minimum, not guaranteed this season, a team option on the second (Hoops
  // Rumors, Dec 2: "his full $2,175,301 salary for '26/27 if he remains under
  // contract through January 7"). That is his five-year minimum times 133
  // days of 174, and 133 days are left on Nov. 30. A day later it would be
  // $2,158,946.
  it("books Thomas in Utah on Nov. 30: two seasons, 133 days of his own minimum", () => {
    const thomas = signed("Cam Thomas")!;
    expect(thomas.teamId).toBe("UTA");
    expect(thomas.paidDays).toBe(133);
    expect(thisYear("Cam Thomas")).toMatchObject({ salary: 2_175_301, guarantee: "non_guaranteed" });
    expect(thisYear("Cam Thomas")!.salary).toBe(Math.round((C.minimumSalaries[5]! / 174) * 133));
    const next = thomas.years.filter((y) => y.leagueYear > YEAR);
    expect(next.map((y) => y.leagueYear)).toEqual(["2027-28"]);
    // Spotrac's 2027-28 page for Utah: $3,219,451.
    expect(next[0]!.salary).toBe(3_219_451);
  });

  // Bradley was a camp invite Utah claimed and converted to a standard
  // contract on Oct. 19: one season at the minimum, not guaranteed (Hoops
  // Rumors, Nov 29: "his contract was non-guaranteed"). Waived Nov. 30, he
  // was paid from opening night through the two days on waivers, Dec. 2: 44
  // days. On the roster an eight-year veteran's one-year minimum counts at
  // the two-year figure (Art. VII §3(f)). Waived, it leaves what he was paid
  // at his own scale, since 44 days' pay is under the two-year figure and the
  // league reimburses none of it (Art. IV §6(h)): $886,741, which Spotrac's
  // Jazz page carries. This read $619,394, 44 days of the two-year figure,
  // from Dec 2 to Dec 7. A converted deal waived in season used to fall
  // through to the contract he had the year before, and Utah was charged
  // nothing.
  it("Bradley's converted camp deal leaves Utah the 44 days it paid him", () => {
    expect(signed("Tony Bradley")).toBeUndefined();
    const bradley = dead("UTA", "Tony Bradley")!;
    expect(bradley).toBeDefined();
    expect(bradley.paidDays).toBe(44);
    expect(salaryForYear(bradley, YEAR)).toBe(Math.round((C.minimumSalaries[8]! / 174) * 44));
    expect(salaryForYear(bradley, YEAR)).toBe(886_741);
    expect(rosterOf(BASE_CONTRACTS, "UTA").some((c) => c.playerName === "Tony Bradley")).toBe(false);
    expect(rosterOf(BASE_CONTRACTS, "UTA").filter((c) => !c.twoWay)).toHaveLength(15);
  });

  // Three months from the signing, and the deadline is Feb. 11. Vincent,
  // Porter and Thomas all signed after Nov. 11, are not free until after the
  // deadline, and cannot be traded this season. (Plumlee, signed Nov. 11,
  // would have been free on deadline day; Sacramento waived him Dec. 7.)
  it("each waits three months from the day he signed, which keeps all three out of the deadline", () => {
    expect(signed("Gabe Vincent")!.tradeableFrom).toBe("2027-02-23");
    expect(signed("Kevin Porter Jr.")!.tradeableFrom).toBe("2027-02-25");
    expect(signed("Cam Thomas")!.tradeableFrom).toBe("2027-02-28");
    for (const name of ["Gabe Vincent", "Kevin Porter Jr.", "Cam Thomas"]) {
      expect(signed(name)!.tradeableFrom! > TRADE_DEADLINE, name).toBe(true);
      expect(signed(name)!.tradeableFrom! > SIM_DATE, name).toBe(true);
    }
  });

  // Memphis signed Lawson Lovering to a 10-day on Nov. 27. He has one year
  // of service: ten days of the one-year minimum is $125,581, and toward the
  // apron a 0/1-year free agent counts at the two-year figure for the same
  // ten days, $140,771 (Art. VII §2(d)(1)(i)(F); Art. I §1(kk)(iii)). The
  // engine added the two-year figure for all 174 days and read Memphis $2.3M
  // high against the apron. Spotrac's apron for Memphis rose $140,771.
  it("a 10-day for a one-year player counts ten days of the two-year minimum toward the apron", () => {
    const lovering = BASE_CONTRACTS.find((c) => c.playerName === "Lawson Lovering" && c.teamId === "MEM")!;
    expect(lovering).toBeDefined();
    expect(salaryForYear(lovering, YEAR)).toBe(125_581);
    expect(lovering.paidDays).toBe(10);
    expect(apronSalaryForYear(lovering, C)).toBe(140_771);
    expect(apronSalaryForYear(lovering, C)).toBe(Math.round((C.minimumSalaries[2]! / 174) * 10));
  });
});
