import type { ApronTier, LeagueConstants } from "./types";

export interface MatchResult {
  /** Maximum incoming salary the acquiring team may absorb. */
  maxIncoming: number;
  /** Machine identifier for which matching rule applied (stable, for tests). */
  rule: string;
  /** Human-readable name of the applied rule, for user-facing copy. */
  ruleLabel: string;
}

export interface MatchOptions {
  /**
   * The flat allowance in Art. VII §6(j). It is normally $250,000, but §6(j)(3)
   * reduces it to $0 if the team's post-assignment Apron Team Salary would
   * exceed the first apron.
   */
  addOn?: number;
  /** What the players sent out take off the team's cap, when that is more than
   * they count for in matching (§6(j)(6), base-year compensation). Room is
   * measured on Team Salary, so it opens up by all of it. */
  leaving?: number;
  /** The team has used its taxpayer mid-level this year, so the Expanded
   * Traded Player Exception is closed to it (§2(e)(2)(iii)(B), row E). What is
   * left is the Standard one: 100% of what it sends, plus the allowance. */
  noExpanded?: boolean;
  /** For a side matched in pieces: says no to a piece another rule forbids. */
  allow?: (piece: SidePiece) => boolean;
}

/** Display names for the matching rules — what users see in verdicts.
 * Year-agnostic: the middle band's dollar figure escalates with the cap
 * (Art. VII §6(j)(1)(iv)) — use `matchRuleLabel(rule, c)` for exact dollars. */
export const MATCH_RULE_LABEL: Record<string, string> = {
  first_apron_100pct: "100% matching — first-apron team",
  second_apron_100pct: "100% matching — second-apron team",
  expanded_tier1_200pct: "expanded matching, 200% + $250k band",
  expanded_tier2_flat: "expanded matching, outgoing + escalated-$7.5M band",
  expanded_tier3_125pct: "expanded matching, 125% + $250k band",
  // Reads correctly both bare ("within its limit (cap-room absorption)") and
  // composed ("legal under cap-room absorption") — the old "absorbed into cap
  // room" broke the latter.
  cap_room_absorption: "cap-room absorption",
  expanded_split: "expanded matching, each part of its side on its own",
  standard_100pct: "100% + $250k matching — the team used its taxpayer mid-level",
  standard_split: "100% + $250k matching, each part of its side on its own",
};

/** Rule label with the year's exact escalated dollar figure filled in. */
export function matchRuleLabel(rule: string, c: LeagueConstants): string {
  if (rule === "expanded_tier2_flat") {
    const m = (c.tradeMatch.escalatedFlatAddOn / 1_000_000).toFixed(1);
    return `expanded matching, outgoing + $${m}M band`;
  }
  return MATCH_RULE_LABEL[rule] ?? rule;
}

/**
 * Maximum salary a team may take back, given how much it sends out and its
 * apron tier *before* the trade.
 *
 * Key correctness points vs. competing trade machines:
 *  - Teams BELOW the first apron use the 2023 CBA expanded formula,
 *    Art. VII §6(j)(1)(iv) (p. 241), applied verbatim:
 *      greater of ( lesser of (200%·out + $250k, out + $7.5M×capGrowth),
 *                   125%·out + $250k )
 *    Only the $7.5M escalates with the cap (÷ the 2023-24 cap); the $250k
 *    amounts are flat. The familiar "$7.5M / $29M breakpoints" are just the
 *    2023-24 crossovers of these formulas — they scale with the cap too.
 *  - Teams AT/ABOVE either apron are limited to 100% (dollar-for-dollar).
 *    There is NO 110% — that was a 2023-24 transition-only rule and is dead.
 *  - Under-cap teams absorb salary using cap room (room first), then match.
 *
 * Note: this returns the matching *ceiling* only. The separate hard-cap rule
 * (taking back > 100% hard-caps you at the first apron) is enforced in
 * `validateTrade`, not here.
 */
export function maxIncomingSalary(
  outgoing: number,
  tier: ApronTier,
  capRoom: number,
  c: LeagueConstants,
  opts: MatchOptions = {},
): MatchResult {
  // Apron teams: strict 100%. No expanded bands, no aggregation premium.
  if (tier === "first_apron") {
    return { maxIncoming: outgoing, rule: "first_apron_100pct", ruleLabel: MATCH_RULE_LABEL.first_apron_100pct! };
  }
  if (tier === "second_apron") {
    return { maxIncoming: outgoing, rule: "second_apron_100pct", ruleLabel: MATCH_RULE_LABEL.second_apron_100pct! };
  }

  // Over-the-cap expanded traded-player formula, per the CBA text.
  const addOn = opts.addOn ?? c.tradeMatch.addOn;
  const { escalatedFlatAddOn } = c.tradeMatch;
  const doubled = outgoing * 2 + addOn; //            (y)(A) 200% + $250k
  const flat = outgoing + escalatedFlatAddOn; //      (y)(B) 100% + $7.5M×growth
  const stretched = outgoing * 1.25 + addOn; //       (z)    125% + $250k
  const expanded = opts.noExpanded ? outgoing + addOn : Math.max(Math.min(doubled, flat), stretched);
  const rule = opts.noExpanded
    ? "standard_100pct"
    : expanded === stretched && stretched > Math.min(doubled, flat)
      ? "expanded_tier3_125pct"
      : doubled <= flat
        ? "expanded_tier1_200pct"
        : "expanded_tier2_flat";
  // A team below the cap may absorb into room and finish up to $250k over the
  // cap (the 2023-CBA "room" allowance — raised from $100k in the prior CBA).
  // It may alternatively use standard matching, so take the greater. The
  // separate first-apron hard-cap check in validateTrade still applies.
  if (tier === "below_cap") {
    const absorption = (opts.leaving ?? outgoing) + Math.max(0, capRoom) + addOn;
    if (absorption >= expanded) {
      return { maxIncoming: absorption, rule: "cap_room_absorption", ruleLabel: MATCH_RULE_LABEL.cap_room_absorption! };
    }
  }
  return { maxIncoming: expanded, rule, ruleLabel: matchRuleLabel(rule, c) };
}

/** One Traded Player Exception within a team's side of a trade: which of the
 * players it sent (by position in the list given), which it replaced them
 * with, and the most that exception could take. */
export interface SidePiece {
  out: number[];
  in: number[];
  maxIncoming: number;
  rule: string;
}

/** Past this many players sent, a side is judged as one sum only. Five
 * players split 52 ways and seven split 877; no real trade has needed more. */
const MAX_SPLIT = 7;

/**
 * Match a team's side of a trade as several exceptions used at once.
 *
 * Art. VII §6(j)(1)(iv) lets a team use the Expanded Traded Player Exception
 * "to replace one (1) or more Traded Players with one (1) or more Replacement
 * Players", and nothing in §6(j) makes every player a team sends one group.
 * So a team sending two players may match each on its own, and what fits is
 * more than one sum allows: each group has its own flat add-on. On Dec 16,
 * 2026 the Clippers sent $30.2M and took back $39.4M, over the $39.3M one sum
 * allows, as Kris Dunn for Zeke Nnaji beside Rui Hachimura and Derrick Jones
 * Jr. for Aaron Gordon.
 *
 * Each player sent is in one group and each player coming back is taken by
 * one group whole. A player marked `alone` was acquired inside two months and
 * cannot be aggregated (§6(j)(4)(i)), so he is a group of one. Returns the
 * arrangement with the fewest groups, or null when none works. The caller
 * decides whether the expanded exception is open to the team at all
 * (§2(e)(2), row E: not if it finishes over the first apron). With
 * `noExpanded` each group is a Standard exception instead.
 */
export function splitSide(
  outgoing: { salary: number; alone?: boolean }[],
  incoming: number[],
  c: LeagueConstants,
  opts: MatchOptions = {},
): SidePiece[] | null {
  const n = outgoing.length;
  if (n === 0 || n > MAX_SPLIT) return null;
  const limit = (salary: number) => maxIncomingSalary(salary, "over_cap", 0, c, opts);
  const total = incoming.reduce((a, b) => a + b, 0);
  // The most any arrangement allows is every player on his own.
  if (total > outgoing.reduce((sum, o) => sum + limit(o.salary).maxIncoming, 0) + 1) return null;

  const items = incoming.map((salary, i) => ({ salary, i })).sort((a, b) => b.salary - a.salary);
  /** Put each incoming player in one group, or say it can't be done. */
  const fit = (groups: number[][]): SidePiece[] | null => {
    const pieces: SidePiece[] = groups.map((out) => {
      const m = limit(out.reduce((sum, i) => sum + outgoing[i]!.salary, 0));
      return { out: [...out], in: [], maxIncoming: m.maxIncoming, rule: m.rule };
    });
    const left = pieces.map((p) => p.maxIncoming);
    const place = (k: number): boolean => {
      if (k === items.length) return !opts.allow || pieces.every(opts.allow);
      const tried = new Set<number>();
      for (let g = 0; g < pieces.length; g++) {
        if (tried.has(left[g]!) || items[k]!.salary > left[g]! + 1) continue;
        tried.add(left[g]!);
        left[g]! -= items[k]!.salary;
        pieces[g]!.in.push(items[k]!.i);
        if (place(k + 1)) return true;
        left[g]! += items[k]!.salary;
        pieces[g]!.in.pop();
      }
      return false;
    };
    return place(0) ? pieces : null;
  };

  // Every way to group the players sent, fewest groups first.
  for (let size = 1; size <= n; size++) {
    let found: SidePiece[] | null = null;
    const groups: number[][] = [];
    const assign = (i: number): boolean => {
      if (i === n) {
        if (groups.length !== size) return false;
        found = fit(groups);
        return found !== null;
      }
      if (groups.length + (n - i) < size) return false;
      if (!outgoing[i]!.alone) {
        for (const g of groups) {
          if (outgoing[g[0]!]!.alone) continue;
          g.push(i);
          if (assign(i + 1)) return true;
          g.pop();
        }
      }
      if (groups.length < size) {
        groups.push([i]);
        if (assign(i + 1)) return true;
        groups.pop();
      }
      return false;
    };
    if (assign(0)) return found;
  }
  return null;
}
