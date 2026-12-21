import { describe, it, expect } from "vitest";
import { arrivalSalary } from "@apron/cba-engine";
import { TRADE_EXCEPTIONS, TRANSACTIONS } from "@apron/data";
import { ADOPTED_FILINGS, BASE_CONTRACTS, C, YEAR, normName } from "@/lib/league";
import { buildTradeCard } from "@/lib/newsDay";
import { feedIso } from "@/lib/feedDate";
import { rewind } from "@/lib/replayRewind";
import { teamLines, termBySlug } from "@/lib/seo";

// Dec 16, 2026: Denver sent Aaron Gordon, Zeke Nnaji, Cleveland's 2031 first
// and Sacramento's 2032 second to the Clippers for Rui Hachimura, Derrick
// Jones Jr. and Kris Dunn. It was the first trade of a player who had signed
// as a free agent in July, the day after those players could first be traded,
// and it showed three things the sheet and the replay had never had to do.

const live = (name: string) => BASE_CONTRACTS.find((c) => !c.deadMoney && normName(c.playerName) === normName(name))!;
const now = (name: string) => live(name).years.find((y) => y.leagueYear === YEAR)!.salary;
const tradeRows = (iso: string) => TRANSACTIONS.filter((t) => t.type === "Trade" && feedIso(t.date) === iso);

describe("a player traded after he signed is on the team that traded for him", () => {
  it("Rui Hachimura signed with the Clippers on Jul 6 and is Denver's, at the salary he signed for", () => {
    expect(live("Rui Hachimura").teamId).toBe("DEN");
    expect(now("Rui Hachimura")).toBe(14_000_000);
    expect(BASE_CONTRACTS.filter((c) => normName(c.playerName) === "rui hachimura")).toHaveLength(1);
  });

  it("and so is everyone the feed says was traded after his newest signing", () => {
    const signedOn = new Map<string, number>();
    for (const t of TRANSACTIONS) {
      if (t.type !== "Signing" && t.type !== "Re-sign") continue;
      if (!signedOn.has(normName(t.player))) signedOn.set(normName(t.player), Date.parse(t.date));
    }
    const seen = new Set<string>();
    const wrong: string[] = [];
    for (const t of TRANSACTIONS) {
      const k = normName(t.player);
      if (t.type !== "Trade" || seen.has(k) || !(Date.parse(t.date) > (signedOn.get(k) ?? Infinity))) continue;
      seen.add(k);
      const to = t.detail.match(/Traded to [^(]*\(([A-Za-z]{2,4})\)/)?.[1]?.replace(/^LA$/, "LAC");
      const c = BASE_CONTRACTS.find((x) => !x.deadMoney && normName(x.playerName) === k && x.years.some((y) => y.leagueYear === YEAR && y.salary > 0));
      if (c && to && c.teamId !== to) wrong.push(`${t.player}: on ${c.teamId}, traded to ${to} ${t.date}`);
    }
    expect(wrong).toEqual([]);
  });

  it("the trade took Denver out of the second apron, and nobody is in it", () => {
    const den = teamLines().find((t) => t.id === "DEN")!;
    expect(den.tier).toBe("first_apron");
    expect(teamLines().filter((t) => t.tier === "second_apron")).toEqual([]);
    expect(termBySlug("second-apron")!.lead!.text).toMatch(/^No team is over the/);
    expect(termBySlug("second-apron")!.metaDescription).toMatch(/^No team is over the/);
  });

  it("Denver has an exception for each player it sent, good for a year", () => {
    const den = TRADE_EXCEPTIONS.filter((r) => r.team === "DEN" && r.expires === "2027-12-16");
    expect(den.map((r) => [r.player, r.amount]).sort()).toEqual([
      ["Aaron Gordon", 1_464_830],
      ["Zeke Nnaji", 7_466_667],
    ]);
  });
});

describe("a trade bonus is the acquiring team's, and comes off when the trade is replayed", () => {
  it("Gordon and Jones Jr. cost their new teams more than they cost their old ones", () => {
    const bonus = (name: string) => ADOPTED_FILINGS.find((a) => normName(a.player) === normName(name))?.tradeBonus;
    expect(now("Aaron Gordon")).toBe(32_818_618);
    expect(bonus("Aaron Gordon")).toBe(32_818_618 - 31_978_037);
    expect(now("Derrick Jones Jr.")).toBe(10_825_396);
    expect(bonus("Derrick Jones Jr.")).toBe(10_825_396 - 10_476_190);
  });

  it("the day before, each was on his old team at his old salary and had not been acquired by trade", () => {
    const pre = rewind(BASE_CONTRACTS, "2026-12-15", ["DEN", "LAC"]);
    const was = (name: string) => pre.find((c) => !c.deadMoney && normName(c.playerName) === normName(name))!;
    expect([was("Aaron Gordon").teamId, was("Aaron Gordon").years.find((y) => y.leagueYear === YEAR)!.salary]).toEqual(["DEN", 31_978_037]);
    expect([was("Derrick Jones Jr.").teamId, was("Derrick Jones Jr.").years.find((y) => y.leagueYear === YEAR)!.salary]).toEqual(["LAC", 10_476_190]);
    for (const n of ["Aaron Gordon", "Zeke Nnaji", "Rui Hachimura", "Derrick Jones Jr.", "Kris Dunn"]) {
      expect(live(n).noAggregate, n).toBe(true);
      expect(was(n).noAggregate, n).toBeUndefined();
      expect(was(n).aggregateFrom, n).toBeUndefined();
    }
  });
});

// From Dec 11 to Dec 18 the card for the Pelicans-Nets trade read Blocked: the
// replay put the four players back, left each stamped as acquired by trade on
// Dec 11, and then refused to combine their salaries in the trade that
// acquired them.
describe("the card for a real trade", () => {
  it("is not blocked by the two-month wait the trade itself starts", () => {
    for (const iso of ["2026-12-11", "2026-12-16"]) {
      const card = buildTradeCard(tradeRows(iso), iso)!;
      expect(card.checks.filter((c) => /acquired by trade within the last two months/.test(c.text)), iso).toEqual([]);
      expect(card.legal, iso).toBe(true);
    }
  });

  // One sum does not work for the Clippers: $30,160,990 out allows $39.26M
  // back, and Gordon and Nnaji are $39.44M before Gordon's bonus. Dunn for
  // Nnaji and the other two for Gordon each fit. Denver's side is one sum.
  it("matches the Clippers' side of the Gordon trade in two parts, and says so", () => {
    const card = buildTradeCard(tradeRows("2026-12-16"), "2026-12-16")!;
    const sides = card.checks.filter((c) => /takes back/.test(c.text)).map((c) => c.text);
    expect(sides).toHaveLength(2);
    expect(sides.find((t) => t.startsWith("LAC"))).toBe(
      "LAC takes back $40.3M against $30.2M out, matched in 2 parts: Kris Dunn for Zeke Nnaji, and Derrick Jones Jr. and Rui Hachimura for Aaron Gordon",
    );
    expect(sides.find((t) => t.startsWith("DEN"))).not.toMatch(/parts/);
    // Said once, of the whole trade: Denver does not finish over the second apron.
    expect(card.checks.some((c) => /finish over the second apron/.test(c.text))).toBe(false);
    const den = card.docket!.find((d) => d.teamId === "DEN")!;
    expect(den.sends.find((s) => s.label === "Aaron Gordon")!.amount).toBe(31_978_037);
    expect(den.tier).toBe("first_apron");
    expect(den.sendsTotal).toBeGreaterThan(den.getsTotal);
    // What arrives is listed at what it costs the team it goes to, so the
    // lines add up to the total: Gordon with the bonus the trade paid him.
    const lac = card.docket!.find((d) => d.teamId === "LAC")!;
    expect(lac.gets.find((s) => s.label === "Aaron Gordon")!.amount).toBe(32_818_618);
    for (const side of card.docket!) expect(side.gets.reduce((n, l) => n + (l.amount ?? 0), 0), side.teamId).toBe(side.getsTotal);
  });

  it("a trade that fits as one sum is not split", () => {
    const card = buildTradeCard(tradeRows("2026-12-11"), "2026-12-11")!;
    expect(card.checks.some((c) => /matched in \d parts/.test(c.text))).toBe(false);
  });
});

// "In no event shall a trade bonus in a Contract be payable more than once"
// (Art. XXIV §2(a)(vi)). The bonus the trade paid is in Gordon's cap hit, and
// the 3% on his contract would have been added to it again.
describe("a trade bonus is paid once", () => {
  it("nobody whose bonus a trade has paid still carries one", () => {
    const paid = ADOPTED_FILINGS.filter((a) => a.tradeBonus);
    expect(paid.map((a) => normName(a.player))).toContain("aaron gordon");
    for (const a of paid) expect(live(a.player).tradeKickerPct, a.player).toBeUndefined();
    expect(arrivalSalary(live("Aaron Gordon"), C)).toBe(now("Aaron Gordon"));
  });

  it("and he has it back when the trade is undone, because then it has not been paid", () => {
    const was = rewind(BASE_CONTRACTS, "2026-12-15", ["DEN", "LAC"]).find((c) => c.playerName === "Aaron Gordon")!;
    expect(arrivalSalary(was, C)).toBe(32_818_618);
  });
});

describe("the picks went with him", () => {
  it("Cleveland's 2031 first and Sacramento's 2032 second are named on every row of the trade", () => {
    const rows = tradeRows("2026-12-16");
    expect(rows).toHaveLength(5);
    for (const r of rows) expect(r.detail, r.player).toContain("a 2031 1st round pick [CLE pick] and a 2032 2nd round pick [SAC pick]");
  });

  it("no first-apron line moved: the Clippers were already capped there and are under it", () => {
    const lac = teamLines().find((t) => t.id === "LAC")!;
    expect(lac.apron).toBeLessThan(C.firstApron);
  });
});
