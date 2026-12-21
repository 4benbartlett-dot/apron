import { describe, it, expect } from "vitest";
import { splitSide, validateTrade, type Trade } from "../src/index";
import { SEASON_2026_27 } from "../src/constants/2026-27";
import { SEASON_2025_26 as C } from "../src/constants/2025-26"; // the fixtures' season
import { contract, filler, league } from "./_fixtures";

// Nothing in Art. VII §6(j) makes all the players a team sends one group. Each
// exception replaces "one (1) or more Traded Players with one (1) or more
// Replacement Players" (§6(j)(1)(iv)), and a team can use several in a trade.

const out = (...salaries: number[]) => salaries.map((salary) => ({ salary }));

describe("splitSide", () => {
  it("finds the Clippers' Dec 16, 2026 trade: Nnaji for Dunn, Gordon for the other two", () => {
    // $30,160,990 as one sum brings back $39.3 million at most; Gordon with his
    // bonus and Nnaji are $40.3 million.
    const parts = splitSide(out(5_684_800, 10_476_190, 14_000_000), [32_818_618, 7_466_667], SEASON_2026_27)!;
    expect(parts.map((p) => [p.out, p.in])).toEqual(expect.arrayContaining([[[0], [1]], [[1, 2], [0]]]));
    for (const p of parts) expect(p.in.reduce((n, i) => n + [32_818_618, 7_466_667][i]!, 0)).toBeLessThanOrEqual(p.maxIncoming + 1);
  });

  it("uses every player once on each side, in as few parts as work", () => {
    const parts = splitSide(out(10_000_000, 8_000_000, 6_000_000), [18_000_000, 21_000_000], C)!;
    expect(parts.flatMap((p) => p.out).sort()).toEqual([0, 1, 2]);
    expect(parts.flatMap((p) => p.in).sort()).toEqual([0, 1]);
    expect(parts).toHaveLength(2);
  });

  it("keeps a player acquired inside two months in a part of his own", () => {
    const parts = splitSide([{ salary: 15_000_000, alone: true }, { salary: 10_000_000 }], [22_000_000], C)!;
    expect(parts.find((p) => p.out.includes(0))!.out).toEqual([0]);
    expect(splitSide([{ salary: 15_000_000, alone: true }, { salary: 10_000_000 }], [27_000_000], C)).toBeNull();
  });

  it("returns nothing when no arrangement works", () => {
    expect(splitSide(out(5_000_000, 5_000_000), [40_000_000], C)).toBeNull();
  });
});

describe("matching in parts, in a trade", () => {
  const twoForTwo = (payroll: number) => {
    const data = league([
      filler("BOS", payroll - 16_000_000),
      contract("a", "BOS", 8_000_000),
      contract("b", "BOS", 8_000_000),
      filler("LAL", 140_000_000),
      contract("y", "LAL", 15_000_000),
      contract("z", "LAL", 15_000_000),
    ]);
    const trade: Trade = {
      teams: ["BOS", "LAL"],
      players: [
        { playerId: "a", from: "BOS", to: "LAL" },
        { playerId: "b", from: "BOS", to: "LAL" },
        { playerId: "y", from: "LAL", to: "BOS" },
        { playerId: "z", from: "LAL", to: "BOS" },
      ],
    };
    return { data, trade };
  };

  it("works under the first apron, where each $8 million brings back more than $15 million", () => {
    const { data, trade } = twoForTwo(180_000_000);
    const v = validateTrade(data, trade, C);
    const bos = v.teams.find((t) => t.teamId === "BOS")!;
    expect(v.legal).toBe(true);
    expect(bos.matchingRule).toBe("expanded_split");
    expect(bos.pieces).toHaveLength(2);
    // The expanded exception's price, whatever the totals say (row E).
    expect(v.hardCaps).toContainEqual(expect.objectContaining({ teamId: "BOS", row: "E", level: "first_apron" }));
    expect(validateTrade(data, { ...trade, oneSum: true }, C).legal).toBe(false);
  });

  it("does not over it: the expanded exception is closed to a team that finishes there (row E)", () => {
    const { data, trade } = twoForTwo(C.firstApron - 5_000_000);
    const v = validateTrade(data, trade, C);
    expect(v.legal).toBe(false);
    expect(v.teams.find((t) => t.teamId === "BOS")!.pieces).toBeUndefined();
  });
});

describe("a trade exception from a sign-and-trade (row J)", () => {
  const absorb = (payroll: number, signAndTrade: boolean) => {
    const data = league([filler("BOS", payroll), filler("LAL", 150_000_000), contract("z", "LAL", 6_000_000)]);
    return validateTrade(
      data,
      {
        teams: ["BOS", "LAL"],
        players: [{ playerId: "z", from: "LAL", to: "BOS" }],
        tpeUse: { BOS: { amount: 6_000_000, preExisting: true, firstApronCap: false, ...(signAndTrade ? { signAndTrade } : {}) } },
      },
      C,
    );
  };

  it("can't be used by a team that finishes over the second apron, and any other can", () => {
    expect(absorb(C.secondApron, true).violations.map((v) => v.ruleId)).toEqual(["tpe_second_apron"]);
    expect(absorb(C.secondApron, false).legal).toBe(true);
  });

  it("hard-caps a team that uses one at the second apron", () => {
    const v = absorb(C.firstApron, true);
    expect(v.legal).toBe(true);
    expect(v.hardCaps.map((h) => [h.teamId, h.row, h.level])).toEqual([["BOS", "J", "second_apron"]]);
  });
});
