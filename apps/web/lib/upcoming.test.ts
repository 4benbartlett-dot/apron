import { describe, it, expect } from "vitest";
import { DATA_AS_OF, EXTENSION_ELIGIBLE, UPCOMING_DEADLINES } from "@apron/data";
import { isOffseason } from "@apron/cba-engine";
import { extensionWindows, mdyIso, upcomingDecisions } from "@/lib/upcoming";
import { BASE_CONTRACTS, CALENDAR, EXTENDED_THIS_YEAR, normName } from "@/lib/league";

// /deadlines printed the tracker's file as pulled. On Dec 26, 2026 that file
// was from Oct 14: it had Jalen Green in Phoenix and Kris Dunn with the
// Clippers, and listed Bey, Pritchard and McDaniels as eligible for the
// extensions they had already signed.
const on = new Map(BASE_CONTRACTS.filter((c) => !c.deadMoney).map((c) => [normName(c.playerName), c]));
const windows = extensionWindows();
const decisions = upcomingDecisions();

describe("the deadlines page", () => {
  it("puts every player on the team he is on", () => {
    for (const w of windows) expect(w.team, w.player).toBe(on.get(normName(w.player))?.teamId);
    expect(windows.find((w) => w.player === "Jalen Green")?.team).toBe("NOP");
    expect(windows.find((w) => w.player === "Kris Dunn")?.team).toBe("DEN");
  });

  it("nobody who has extended since July is on the list of windows", () => {
    expect(windows.filter((w) => EXTENDED_THIS_YEAR.has(normName(w.player)))).toEqual([]);
  });

  it("in season, a window is open only when the extension could start next season", () => {
    if (isOffseason(DATA_AS_OF, CALENDAR)) return;
    const name = (n: string) => windows.find((w) => w.player === n);
    for (const w of windows.filter((x) => x.now)) {
      const after = on.get(normName(w.player))!.years.filter((y) => y.leagueYear > "2026-27" && y.salary > 0);
      expect(after.length, w.player).toBeLessThanOrEqual(1);
    }
    expect(name("Kris Dunn")?.now).toBe(true); // in his last season
    expect(name("Josh Hart")?.now).toBe(true); // an option on the next one
    expect(name("Andrew Nembhard")?.opens).toBe("2027-07-01"); // the next one guaranteed
    expect(name("Jaylen Brown")?.opens).toBe("2027-07-01"); // two more, guaranteed
    // Player options for 2027-28, and anniversaries still to come.
    expect(name("Giannis Antetokounmpo")?.opens).toBe("2027-01-06");
    expect(name("Brandon Ingram")?.opens).toBe("2027-02-12");
  });

  it("an option already decided is not ahead", () => {
    // Towns turned his 2027-28 option down as part of his extension; the
    // tracker still listed it the next day.
    expect(decisions.filter((d) => d.player === "Karl-Anthony Towns" && d.kind === "PLAYER")).toEqual([]);
    expect(decisions.every((d) => d.on >= DATA_AS_OF)).toBe(true);
  });

  it("a waived player's dates go with him, and a two-way player's stay", () => {
    // Spotrac still listed both a month after they were waived.
    expect(decisions.filter((d) => ["Orlando Robinson", "Dalen Terry"].includes(d.player))).toEqual([]);
    expect(decisions.find((d) => d.player === "RayJ Dennis")).toMatchObject({ team: "ATL", kind: "RFA / QO" });
  });

  it("is a recent pull: most of what it lists is still ahead, and few names have left the league", () => {
    const listed = UPCOMING_DEADLINES.filter((r) => r.kind !== "EXTENSION ELIGIBLE");
    const ahead = listed.filter((r) => mdyIso(r.date) >= DATA_AS_OF);
    expect(ahead.length / listed.length).toBeGreaterThan(0.75);
    expect(decisions.length / ahead.length).toBeGreaterThan(0.9);
    expect(windows.length / EXTENSION_ELIGIBLE.length).toBeGreaterThan(0.85);
  });
});
