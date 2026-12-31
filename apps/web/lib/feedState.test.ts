import { describe, it, expect } from "vitest";
import { spendingPower } from "@apron/cba-engine";
import {
  BASE_CONTRACTS,
  C,
  TEAM_IDS,
  consumedFor,
  currentSalary,
  feedStateOf,
  freeAgentsOf,
  teamMeta,
} from "@/lib/league";
import { getLeagueData } from "@apron/data";

// FEED_TEAM_STATE: how each team's real July actually happened — audited by
// five agents replaying every feed signing against the exception system
// (packages/data/src/feed-team-state.json carries the per-signing rationale).
// Born from @LukaDoncicSZN's launch-day report that LAL was offered the
// NT-MLE/BAE despite operating as a cap-room team.

const mechIds = (team: string, committedPlusHolds: number, committed: number) =>
  spendingPower(committedPlusHolds, C, {
    apronSalary: committed,
    roomTeam: feedStateOf(team).roomTeam,
    consumed: consumedFor([], team),
  }).mechanisms.map((m) => m.id);

describe("feed-derived team state (the LAL report + league sweep)", () => {
  it("LAL: room team, Room MLE fully spent, S&T first-apron hard cap, forced renounces", () => {
    const s = feedStateOf("LAL");
    expect(s.roomTeam).toBe(true);
    expect(s.consumed.room_mle).toBe(C.roomMLE); // Sexton, to the dollar
    expect(s.hardCap).toBe(C.firstApron); // Kessler S&T
    expect(s.forcedRenounced.has("lebron james")).toBe(true);
    // Over-cap room team: NO NT-MLE/BAE/TP-MLE, and the Room MLE is used up.
    const ids = mechIds("LAL", 195_286_168, 195_286_168);
    expect(ids).not.toContain("ntmle");
    expect(ids).not.toContain("bae");
    expect(ids).not.toContain("tpmle");
    expect(ids).not.toContain("room_mle"); // fully consumed
    expect(ids).toContain("minimum");
  });

  it("BOS: NT-MLE fully spent (Robinson) + first-apron hard cap", () => {
    const s = feedStateOf("BOS");
    expect(s.consumed.ntmle).toBe(C.nonTaxpayerMLE);
    expect(s.hardCap).toBe(C.firstApron);
    const ids = mechIds("BOS", 198_200_000, 198_200_000);
    expect(ids).not.toContain("ntmle"); // spent
    expect(ids).toContain("bae"); // BAE still live for BOS
  });

  // CORRECTED Jul 28. The July audit read De'Anthony Melton's y1 landing on the
  // Bi-Annual Exception to the dollar ($5,477,000 = the 2026-27 BAE exactly) as
  // proof GSW spent the BAE, and pinned a FIRST-apron cap. Two things broke it:
  // Draymond re-signed for the $27,678,571 he opted out of and put Golden State
  // ~$213.5M — past the first apron, which a first-apron hard cap makes
  // impossible — and Bobby Marks named the exception outright ("The tax ML is
  // designated to De'Anthony Melton"). So the cap is real but it's the SECOND
  // apron, which is why Marks frames Golden State's room as "$8.3M below the
  // 2nd apron". The exact-dollar BAE coincidence was a trap.
  it("GSW: Melton's taxpayer MLE hard-caps them at the SECOND apron", () => {
    const s = feedStateOf("GSW");
    expect(s.hardCap).toBe(C.secondApron);
    // The FULL exception: Melton's y1 is $6,064,000, the 2026-27 taxpayer MLE
    // to the dollar. It was carried at $5,477,000 on reported terms, which left
    // Golden State holding a phantom $587k of an exception the signed contract
    // had already spent — surfacing as an offer the team could not make.
    expect(s.consumed.tpmle).toBe(C.taxpayerMLE);
    expect(s.consumed.bae ?? 0).toBe(0);
    expect(s.hardCapSource).toContain("Melton");
  });

  it("UTA: NT-MLE legally split across two signings, remainder available", () => {
    const s = feedStateOf("UTA");
    expect(s.consumed.ntmle).toBe(12_000_000); // Hayes + Okogie, $6.0M each as filed
    expect(s.hardCap).toBe(C.firstApron);
    const power = spendingPower(171_505_322, C, {
      apronSalary: 171_505_322,
      consumed: consumedFor([], "UTA"),
    });
    const nt = power.mechanisms.find((m) => m.id === "ntmle");
    expect(nt?.maxSalary).toBe(C.nonTaxpayerMLE - 12_000_000); // $3,044,000 left
  });

  it("CHI: room team — MLEs dead even though they sit under the cap", () => {
    const s = feedStateOf("CHI");
    expect(s.roomTeam).toBe(true);
    expect(s.forcedRenounced.has("jaden ivey")).toBe(true);
    const ids = mechIds("CHI", 142_783_119, 142_783_119);
    expect(ids).toContain("cap_room");
    expect(ids).toContain("room_mle"); // unspent — still available
    expect(ids).not.toContain("ntmle");
    expect(ids).not.toContain("bae");
  });

  it("DET + WAS carry sign-and-trade hard caps; DEN/NYK stay clean controls", () => {
    expect(feedStateOf("DET").hardCap).toBe(C.firstApron); // Collins S&T (Jul 1)
    expect(feedStateOf("WAS").hardCap).toBe(C.firstApron); // Middleton S&T (Jul 8)
    // Charlotte was the second control until Oct 2 2026: it absorbed
    // Finney-Smith into its NT-MLE in July (AP, Hoops Rumors), which the
    // feed-state audit had missed. Toronto took its place until Nov 14, when
    // it turned out to be capped too (the next test).
    for (const t of ["DEN", "NYK"]) {
      const s = feedStateOf(t);
      expect(s.roomTeam).toBe(false);
      expect(s.hardCap).toBe(Infinity);
      expect(Object.keys(s.consumed)).toHaveLength(0);
      expect(teamMeta(t).id).toBe(t);
    }
  });

  // Toronto traded Ingram and Dick ($47,131,511) for Kawhi Leonard
  // ($50,300,000) on Sep 14. Taking back $3.17M more than it sent is the
  // Expanded Traded Player Exception, and using it caps a team at the first
  // apron (Art. VII §2(e)(4), row E). The sheet said "no hard cap" for two
  // months; a Raptors fan replying on X had it right, and Hoops Rumors' list
  // agrees. Checked against that list on Nov 14: all 30 teams' levels match.
  it("TOR: the Leonard trade took back more than it sent, so the first apron is a hard cap", () => {
    const s = feedStateOf("TOR");
    expect(s.hardCap).toBe(C.firstApron);
    expect(s.hardCapSource).toMatch(/Kawhi Leonard/);
    expect(Object.keys(s.consumed)).toHaveLength(0);
    const sent = 40_000_000 + 7_131_511;
    expect(50_300_000).toBeGreaterThan(sent + 250_000);
  });

  it("every team's hard cap is the level Hoops Rumors lists (Nov 14, 2026)", () => {
    const first = ["ATL", "BOS", "CHA", "CHI", "CLE", "DAL", "DET", "IND", "LAC", "LAL", "MEM", "MIA", "MIL", "NOP", "PHI", "POR", "SAC", "SAS", "TOR", "UTA", "WAS"];
    const second = ["GSW", "HOU", "MIN", "PHX"];
    const none = ["BKN", "DEN", "NYK", "OKC", "ORL"];
    for (const t of first) expect(feedStateOf(t).hardCap, t).toBe(C.firstApron);
    for (const t of second) expect(feedStateOf(t).hardCap, t).toBe(C.secondApron);
    for (const t of none) expect(feedStateOf(t).hardCap, t).toBe(Infinity);
    expect(first.length + second.length + none.length).toBe(30);
  });

  it("ATL: Landale took the NT-MLE (not Bird) — $14.1M consumed, first-apron cap", () => {
    // Community-audit correction: an earlier pass misread this as an own-FA
    // re-sign. Gozlan: ATL's Non-Bird rights were too low, so Landale's deal
    // used "nearly their entire $15 million mid-level exception."
    const s = feedStateOf("ATL");
    expect(s.consumed.ntmle).toBe(14_100_000); // his filed salary; reported as "$14M"
    expect(s.hardCap).toBe(C.firstApron); // NT-MLE use hard-caps in-world
    expect(s.hardCapSource).toContain("Landale");
    const power = spendingPower(178_000_000, C, {
      apronSalary: 178_000_000,
      consumed: consumedFor([], "ATL"),
    });
    const nt = power.mechanisms.find((m) => m.id === "ntmle");
    expect(nt?.maxSalary).toBe(C.nonTaxpayerMLE - 14_100_000); // $944,000 left
  });

  it("every in-world hard cap names its source move", () => {
    // GSW dropped off this list on Jul 28 — see the Draymond falsification above.
    for (const t of ["ATL", "BOS", "DET", "IND", "LAC", "LAL", "MIA", "PHI", "SAS", "UTA"]) {
      const s = feedStateOf(t);
      expect(s.hardCap, t).toBe(C.firstApron);
      expect(s.hardCapSource, t).toBeTruthy();
    }
    // Taxpayer-MLE users are capped at the SECOND apron, not the first (Gozlan
    // on Kennard: TP-MLE unless PHX ducked the first apron, which it never did;
    // Marks on Melton: "The tax ML is designated to De'Anthony Melton"). Both
    // finished over the first apron, as Art. VII §6(f)(1) asks, and spent the
    // exception in full — GSW was carried at a partial $5,477,000 while Melton's
    // terms were still reported rather than signed.
    for (const [t, consumed] of [
      ["PHX", C.taxpayerMLE],
      ["GSW", C.taxpayerMLE],
    ] as const) {
      const s = feedStateOf(t);
      expect(s.hardCap, t).toBe(C.secondApron);
      expect(s.consumed.tpmle, t).toBe(consumed);
      expect(s.hardCapSource, t).toContain("Taxpayer MLE");
    }
    // Houston ducked it: Finney-Smith left on Jul 6 and Smart's contract was
    // filed on Jul 10, with the Rockets at about $198.1M. That is $6,064,000 of
    // the full mid-level, still capped at the second apron (§6(f)(5)).
    const hou = feedStateOf("HOU");
    expect(hou.hardCap).toBe(C.secondApron);
    expect(hou.consumed).toEqual({ ntmle: C.taxpayerMLE });
    expect(hou.hardCapSource).toContain("Marcus Smart");
  });

  // Jul 9 2026 audit: /team/IND showed $222.1M committed (a second-apron badge)
  // against a FIRST-apron hard cap from Oubre's partial NT-MLE — a state the
  // CBA cannot produce, so one side had to be wrong. The books were, three
  // ways: Braden Smith's draft-rights trade surname-matched CHI's Jalen Smith
  // onto IND (applyTrades fallback), Potter's NON-guaranteed $2.8M was charged
  // as dead money after his Jul 8 waive, and Nance's agreed-but-unexecutable
  // vet-min was booked at full charge (now pendingSignings). PHX and HOU
  // carried the mirror error: Kennard's and Smart's taxpayer-MLE deals were
  // booked $304k hot off a source estimate and attributed to a partial NT-MLE,
  // pinning the wrong (first-apron) hard cap on second-apron-capped teams.
  describe("hard-cap coherence (the IND/PHX/HOU July audit)", () => {
    const bookedSalary = (team: string) =>
      BASE_CONTRACTS.filter((c) => c.teamId === team).reduce((s, c) => s + currentSalary(c), 0);

    // The ONE state the CBA does allow above a hard cap: a deal that is agreed
    // and reported but not yet filed, on a team that still has a clearing move
    // to make. Cleveland sat here from Aug 20 to Aug 28 — Harden's 3y/$97M
    // landed $1,527,106 over the first-apron cap the Watson sign-and-trade
    // created, and the analysts who sourced the $28.4M of room (Gozlan, Keith
    // Smith) named the route out in the same breath: stretch Cam Whitmore. On
    // Aug 28 the feed carried the waive and Cleveland came off this list, which
    // is the only direction it may move. A team appearing here for any other
    // reason is our bug.
    const AGREED_NOT_FILED: string[] = [];

    it("INVARIANT: no team's booked salary exceeds its own in-world hard cap at rest", () => {
      const over: string[] = [];
      for (const t of TEAM_IDS) {
        const booked = bookedSalary(t);
        const cap = feedStateOf(t).hardCap;
        if (booked > cap) over.push(t);
      }
      expect(over.sort()).toEqual([...AGREED_NOT_FILED].sort());
    });

    it("Cleveland's overage cleared the way it was reported to: Whitmore stretched", () => {
      // Eight days over its own hard cap on an agreed-but-unfiled Harden, and
      // the filed answer was the one Marks and Gozlan named: waive Whitmore and
      // stretch his $5,458,310 over three seasons under Art. VII §7(d)(5).
      // His charge is $1,819,437 in each of 2026-27 through 2028-29 — the
      // "about $1.82 million" the beat writers printed — and Spotrac's Cleveland
      // figure fell by exactly the $3,638,873 that frees. The list above is
      // empty again, and the team page no longer needs a sourced way out.
      // Since Sep 18 he is also a Nugget, on a two-way: a second row, with no
      // cap salary on it, and Cleveland's charge untouched by it.
      const whitmore = BASE_CONTRACTS.filter((c) => c.playerName === "Cam Whitmore");
      expect(whitmore).toHaveLength(2);
      const dead = whitmore.find((c) => c.deadMoney)!;
      expect(dead.teamId).toBe("CLE");
      expect(dead.years.map((y) => y.salary)).toEqual([1_819_437, 1_819_437, 1_819_437]);
      const twoWay = whitmore.find((c) => !c.deadMoney)!;
      expect(twoWay.teamId).toBe("DEN");
      expect(twoWay.signedUsing).toBe("Two-Way");
      expect(currentSalary(twoWay)).toBe(0);
      expect(feedStateOf("CLE").pendingRelief).toBeUndefined();

      // What the stretch leaves buys a rookie, not a veteran. Marks: the stretch
      // puts Cleveland "~32M under the 1st Apron to sign Harden + one more
      // player." After Harden there was $2,111,767 — over the rookie minimum,
      // and $337,654 short of what Art. VII §3(f) charges for a one-year
      // veteran minimum. Cleveland's 15th man had to be a rookie or a two-way,
      // and on Sep 2 it was: Khalifa Diop, a 2022 second-rounder, via the
      // second-round exception with a $1,357,763 first year — the 0-YOS
      // minimum, and exactly what Spotrac's Cleveland figure rose by. Harden
      // filed on Sep 8 at $30,647,619 — 5% raises on $96.54M, not the 8% the
      // reported $97M back-solved to — which took $709,348 more. What is left
      // now, $45,045, buys nobody: the sheet is full. (It read $44,656 for a
      // day: Meleek Thomas's second-round-exception deal was booked $389 above
      // the 0-YOS minimum it actually starts at, and Spotrac's Cleveland
      // figure — $208,969,955 — is now ours to the dollar.)
      const diop = BASE_CONTRACTS.find((c) => c.playerName === "Khalifa Diop")!;
      expect(diop.teamId).toBe("CLE");
      expect(currentSalary(diop)).toBe(C.minimumSalaries[0]);
      const under = feedStateOf("CLE").hardCap - bookedSalary("CLE");
      console.log(`  CLE under its hard cap by $${under.toLocaleString()} with Harden and Diop booked`);
      expect(under).toBe(45_045);
      expect(under + currentSalary(diop)).toBe(1_402_808);
      expect(under).toBeLessThan(C.minimumSalaries[0]!);
    });

    it("Harden's expiring deal reproduces the contract history Marks published", () => {
      // Bobby Marks' list of Harden's last four contracts has the expiring one
      // as "7/6/25: 2/$81.5M w/LA Clippers (Player Option)". Our two years sum
      // to that exactly, and the option year is the $42.3M he declined in June.
      // This is the cleanest external check there is on a base-data row: a
      // rescrape that drifts either year breaks the sum here.
      const harden = getLeagueData().contracts.find((c) => c.playerName === "James Harden")!;
      const y = (yr: string) => harden.years.find((x) => x.leagueYear === yr)?.salary ?? 0;
      expect(y("2025-26") + y("2026-27")).toBe(81_500_000);
      expect(y("2026-27")).toBe(42_317_307);
    });

    it("Mathurin is a Pelican, and the Clippers' $27.6M hold is gone with him", () => {
      // For most of August he was the largest cap hold in the league: a
      // restricted free agent coming off his rookie scale, included on the
      // Clippers' books at 300% of a $9,187,573 prior salary under Art. VII
      // §4(d)(1)(ii) — the 300% prong rather than 250% because that salary was
      // below the estimated average. Bobby Marks counted him at his $8.8M
      // QUALIFYING OFFER instead, a different quantity, and both were right.
      //
      // It resolved on Aug 26 by a route neither number anticipated. The
      // Clippers withdrew the qualifying offer WITH HIS CONSENT, which made him
      // unrestricted and let him sign straight to New Orleans — and that was
      // the only path available, because his two-year deal carries a second-year
      // player option: an offer sheet needs two years excluding options, and a
      // sign-and-trade needs three seasons under Art. VII §8(e)(1). The 300%
      // rule itself stays pinned by Jalen Duren in rosterIntegrity.test.ts.
      const mathurin = BASE_CONTRACTS.find((c) => c.playerName === "Bennedict Mathurin")!;
      expect(mathurin.teamId).toBe("NOP");
      expect(currentSalary(mathurin)).toBe(7_500_000); // filed Sep 10 at 2yr/$15.375M: $7.5M, then $7.875M
      expect(freeAgentsOf(BASE_CONTRACTS).some((f) => f.playerName === "Bennedict Mathurin")).toBe(false);
      expect(
        freeAgentsOf(BASE_CONTRACTS).filter((f) => f.priorTeam === "LAC").map((f) => f.playerName),
      ).not.toContain("Bennedict Mathurin");
    });

    it("the filed stretch reproduces the room the beat writers published", () => {
      // The room BEFORE Harden, now that the stretch is on the books: $32,050,427
      // ($32,050,038 until Meleek Thomas's first year was corrected to the
      // 0-YOS minimum). SI said "$31.9 million"; Marks said "~32M". If a rescrape moves
      // Whitmore's charge or Harden's year one, that agreement breaks here
      // rather than silently on the card. Diop (Sep 2) came after both
      // numbers were published, so he is set aside with Harden.
      const harden = BASE_CONTRACTS.find((c) => c.playerName === "James Harden")!;
      const diop = BASE_CONTRACTS.find((c) => c.playerName === "Khalifa Diop")!;
      const room = feedStateOf("CLE").hardCap - (bookedSalary("CLE") - currentSalary(harden) - currentSalary(diop));
      expect(room).toBe(32_050_427);
      expect(Math.abs(room - 31_900_000)).toBeLessThan(250_000);
    });

    it("NOP: Mathurin's $7.5M could only be the non-taxpayer MLE, which hard-caps them at the first apron", () => {
      // Booked Aug 26 with no exception. New Orleans is ~$205M committed, so
      // it cannot be a room signing; y1 exceeds the BAE ($5,477,000) and the
      // taxpayer MLE ($6,064,000); the NT-MLE is the only lawful vehicle, and
      // Art. VII §6(g)(3) freezes the first apron as a hard cap once it is used.
      const s = feedStateOf("NOP");
      expect(s.hardCap).toBe(C.firstApron);
      expect(s.consumed.ntmle).toBe(7_500_000);
      expect(s.hardCapSource).toContain("Mathurin");
      const under = C.firstApron - bookedSalary("NOP");
      expect(under).toBeGreaterThan(0);
    });

    it("MIN: Kuminga's taxpayer MLE hard-caps them at the SECOND apron, and the Green trade made it fit", () => {
      // Aug 26: Jonathan Kuminga, 2yr/$12,431,200 with a 2027-28 player
      // option. Prior team Atlanta, so no Bird rights; y1 is $6,064,000, the
      // 2026-27 taxpayer mid-level to the dollar, and ESPN/Hoops Rumors say
      // that is the exception used. Using it freezes the second apron as a
      // hard cap for the season (Art. VII §6(g)(3)).
      const s = feedStateOf("MIN");
      expect(s.hardCap).toBe(C.secondApron);
      expect(s.consumed.tpmle).toBe(C.taxpayerMLE);
      expect(s.hardCapSource).toContain("Kuminga");
      const kuminga = BASE_CONTRACTS.find((c) => c.playerName === "Jonathan Kuminga")!;
      expect(kuminga.teamId).toBe("MIN");
      expect(currentSalary(kuminga)).toBe(C.taxpayerMLE);

      // Aug 29: Josh Green ($14,679,012) and cash to Utah for Cody Williams
      // ($6,015,600) and John Konchar ($6,165,000); Aug 30: Konchar waived and
      // stretched to $2,055,000 a season — Marks' "$2.05M cap hit over 3
      // seasons". Spotrac printed all three trade rows backwards, which is why
      // feed-corrections.json exists; their own Utah figure ($180,515,680)
      // reproduces the corrected direction to the dollar.
      const green = BASE_CONTRACTS.find((c) => c.playerName === "Josh Green")!;
      const williams = BASE_CONTRACTS.find((c) => c.playerName === "Cody Williams")!;
      const konchar = BASE_CONTRACTS.filter((c) => c.playerName === "John Konchar");
      expect(green.teamId).toBe("UTA");
      expect(williams.teamId).toBe("MIN");
      expect(konchar).toHaveLength(1);
      expect(konchar[0]!.teamId).toBe("MIN");
      expect(konchar[0]!.deadMoney).toBe(true);
      expect(konchar[0]!.years.map((y) => y.salary)).toEqual([2_055_000, 2_055_000, 2_055_000]);

      // Under the cap it created, with room for the 15th man Marks says they can sign.
      const under = C.secondApron - bookedSalary("MIN");
      console.log(`  MIN under its second-apron hard cap by $${under.toLocaleString()}`);
      expect(under).toBeGreaterThan(0);
      expect(under).toBeGreaterThanOrEqual(C.minimumSalaries[2]!);
    });

    it("IND: Oubre's official 2yr/$16.5M partial NT-MLE — booked = consumed, $1.6M under the cap (HR, Jul 1)", () => {
      const oubre = BASE_CONTRACTS.find((c) => c.playerName === "Kelly Oubre Jr.")!;
      expect(oubre.teamId).toBe("IND");
      expect(currentSalary(oubre)).toBe(8_050_000); // 16.5M/2.05, NOT the $17M headline's 8,292,683
      expect(feedStateOf("IND").consumed.ntmle).toBe(8_050_000);
      // Hoops Rumors printed "just $1.6MM below a first-apron hard cap with 14
      // players under contract" on Jul 1, and our sheet landed exactly
      // $1,600,035 below on 14 — the check that originally proved the audit.
      // That literal is a POINT-IN-TIME fact, not an invariant: Indiana has
      // since waived Taelon Peter (Jul 20) and added Jalen Slawson on a two-way
      // (Jul 22), so the headroom legitimately moved. What must stay true is
      // the relationship the audit was really about — the NT-MLE hard cap binds
      // and Indiana is under it.
      expect(bookedSalary("IND")).toBeLessThan(C.firstApron);
      expect(feedStateOf("IND").hardCap).toBe(C.firstApron);
    });

    it("IND books exclude Jalen Smith (CHI's) and Potter dead money, and now carry Nance", () => {
      const smith = BASE_CONTRACTS.filter((c) => c.playerName === "Jalen Smith");
      expect(smith).toHaveLength(1);
      expect(smith[0]!.teamId).toBe("CHI"); // Braden Smith's rights trade must not move him
      // Potter was waived clean on Jul 8 (nothing guaranteed) and CLAIMED off
      // waivers by Portland on Jul 10 — a claimed contract moves, it is not
      // dead money. He is a Blazer at his exercised, non-guaranteed option
      // ($2,801,346, Spotrac's Portland page), and Indiana carries nothing.
      const potter = BASE_CONTRACTS.filter((c) => c.playerName === "Micah Potter");
      expect(potter).toHaveLength(1);
      expect(potter[0]!.deadMoney).toBeFalsy();
      expect(potter[0]!.teamId).toBe("POR");
      expect(currentSalary(potter[0]!)).toBe(2_801_346);
      // Nance was held pending from Jul 8 because his deemed minimum charge did
      // not FIT under Indiana's Oubre hard cap — a cap objection, not a doubt
      // about the deal. Indiana's sheet has since fallen far enough that it
      // does fit, so the hold is released and the charge is real. What the
      // original test was protecting is the hard cap, and that still binds.
      const nance = BASE_CONTRACTS.find((c) => c.playerName === "Larry Nance Jr.")!;
      expect(nance.teamId).toBe("IND");
      expect(currentSalary(nance)).toBe(C.minimumSalaries[2]);
      expect(freeAgentsOf(BASE_CONTRACTS).some((f) => f.playerName === "Larry Nance Jr.")).toBe(false);
      expect(bookedSalary("IND")).toBeLessThan(C.firstApron);
    });

    it("PHX + HOU: deals at the taxpayer amount booked at exactly the exception (y1 $6,064,000)", () => {
      for (const [name, team] of [["Luke Kennard", "PHX"], ["Marcus Smart", "HOU"]] as const) {
        const c = BASE_CONTRACTS.find((x) => x.playerName === name)!;
        expect(c.teamId, name).toBe(team);
        // A signings.json rescrape regressing to the 6,368,000 estimate fails here.
        expect(currentSalary(c), name).toBe(C.taxpayerMLE);
      }
      expect(bookedSalary("PHX")).toBeLessThanOrEqual(C.secondApron);
    });
  });

  it("session moves stack on top of feed consumption", () => {
    const merged = consumedFor(
      [
        {
          kind: "sign",
          label: "x",
          playerId: "p",
          playerName: "P",
          teamId: "UTA",
          salary: 1_000_000,
          years: 1,
          mechanism: "ntmle",
        } as never,
      ],
      "UTA",
    );
    expect(merged.ntmle).toBe(12_000_000 + 1_000_000);
  });
});
