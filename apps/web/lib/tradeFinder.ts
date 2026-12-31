import { validateTrade, tradeableOn, type LeagueData } from "@apron/cba-engine";
import { C, TEAM_IDS, currentSalary, rosterOf, assetMeterValue, tradeTiming, judgeWithExceptions, hardCapDetailFor, type Move } from "./league";

export interface FinderPlayer {
  playerId: string;
  playerName: string;
  salary: number;
}
export interface TradePackage {
  /** Team sending the package to acquire the target. */
  acquirer: string;
  seller: string;
  players: FinderPlayer[];
  /** Extra seller players that come back WITH the target (to fix the
   * seller's own salary matching, or as throw-ins that make the math work). */
  sweeteners: FinderPlayer[];
  outSalary: number;
  inSalary: number;
  targetSalary: number;
  valueGiven: number;
}

/** How far a package and what comes back may be apart, and how many of the
 * closest are put to the engine. */
const WIDE_GAP = 15_000_000;
const WIDE_TRIES = 30;

const size = (p: TradePackage) => p.players.length + p.sweeteners.length;

const toFinder = (c: {
  playerId: string;
  playerName: string;
}, salary: number): FinderPlayer => ({
  playerId: c.playerId,
  playerName: c.playerName,
  salary,
});

/** What the board knows that the engine isn't told: the hard caps moves have
 * already set, and the session's moves, which say what exceptions are left. */
export interface FinderRules {
  moves?: Move[];
  hardCapOf?: (team: string) => number;
  /** Stop looking further once this many packages are found. */
  enough?: number;
}

/** All subsets of `arr` with size 1..k. */
function subsetsUpTo<T>(arr: T[], k: number): T[][] {
  const res: T[][] = [];
  const rec = (start: number, cur: T[]) => {
    if (cur.length) res.push([...cur]);
    if (cur.length === k) return;
    for (let i = start; i < arr.length; i++) {
      cur.push(arr[i]!);
      rec(i + 1, cur);
      cur.pop();
    }
  };
  rec(0, []);
  return res;
}

/**
 * Find legal trade packages the `acquirer` can send to get `targetId`. Searches
 * subsets (up to `maxPlayers`) of the acquirer's tradeable roster, validates
 * each against the full CBA (both teams' matching, aprons, aggregation) and the
 * hard caps the teams already have, and ranks by salary fit, then least value
 * given up, then fewest players.
 *
 * A package worth more than the target needs the seller to send others with
 * him. Those come from its whole roster, up to three, closest salaries first.
 * Until Dec 30, 2026 they came from its eight cheapest, two at most, so Jimmy
 * Butler for Andrew Wiggins, Jović, Hardaway and Richards was legal on the
 * board and "no legal package" here. If nothing works on salaries alone, every
 * package is tried again with the exceptions the board would use.
 */
export function findTradePackages(
  league: LeagueData,
  acquirer: string,
  targetId: string,
  maxPlayers = 3,
  limit = 10,
  /** Kept free-agent holds per team — consume below-cap absorption room. */
  capHolds: Record<string, number> = {},
  /** The day the trade is made: a freeze that has lifted by then doesn't
   * count. Omitted = today's freezes all hold. */
  date?: string,
  rules: FinderRules = {},
): TradePackage[] {
  const target = league.contracts.find((c) => c.playerId === targetId);
  if (!target) return [];
  const seller = target.teamId;
  if (seller === acquirer) return [];
  // The two teams' contracts are all a trade between them turns on. With the
  // whole league's in hand every check read through six hundred of them, and
  // a search of all thirty teams took twenty seconds.
  const data: LeagueData = { ...league, contracts: league.contracts.filter((c) => c.teamId === acquirer || c.teamId === seller) };
  const targetSalary = currentSalary(target);

  // Tradeable roster: players with a current salary, free to move on `date`.
  const roster = rosterOf(data.contracts, acquirer).filter((c) => tradeableOn(c, date));
  // Acquirer packages: nothing at all (pure cap-room absorption) up to 3 players.
  const combos: (typeof roster)[] = [[], ...subsetsUpTo(roster, maxPlayers)];
  // Seller sweeteners: cheapest tradeable non-target pieces, tried when the
  // plain package fails (they raise the seller's outgoing so it can take
  // back more — the classic "filler comes back with the star" construction).
  const others = rosterOf(data.contracts, seller)
    .filter((c) => tradeableOn(c, date) && c.playerId !== targetId)
    .sort((a, b) => currentSalary(a) - currentSalary(b));
  const fillers = others.slice(0, 8);
  const fillerSets: (typeof fillers)[] = [[], ...subsetsUpTo(fillers, 2)];
  const total = (cs: typeof roster) => cs.reduce((s, c) => s + currentSalary(c), 0);
  const wideSets = subsetsUpTo(others, 3).map((set) => ({ set, salary: total(set) }));
  /** The closest fits from the seller's whole roster, for a package that is
   * worth more than the target. */
  const closest = (outSalary: number) =>
    outSalary <= targetSalary
      ? []
      : wideSets
          .map((w) => ({ set: w.set, gap: Math.abs(targetSalary + w.salary - outSalary) }))
          .filter((w) => w.gap < WIDE_GAP)
          .sort((a, b) => a.gap - b.gap)
          .slice(0, WIDE_TRIES)
          .sort((a, b) => a.set.length - b.set.length || a.gap - b.gap)
          .map((w) => w.set);

  const tryTrade = (pkg: typeof roster, sweet: typeof fillers, withExceptions: boolean): boolean => {
    const trade = {
      teams: [acquirer, seller],
      players: [
        { playerId: targetId, from: seller, to: acquirer },
        ...sweet.map((c) => ({ playerId: c.playerId, from: seller, to: acquirer })),
        ...pkg.map((c) => ({ playerId: c.playerId, from: acquirer, to: seller })),
      ],
      capHolds,
      ...(date ? { date, timing: tradeTiming(date) } : {}),
    };
    const v = withExceptions ? judgeWithExceptions(data, trade, rules.moves ?? []).verdict : validateTrade(data, trade, C);
    if (!v.legal) return false;
    // A hard cap a team already has. The board blocks these; the finder used
    // to offer them.
    return !rules.hardCapOf || v.teams.every((t) => {
      const cap = hardCapDetailFor(t.teamId, rules.hardCapOf!(t.teamId));
      return !cap || t.postTradeSalary <= cap.line + 1;
    });
  };

  const search = (wide: boolean, withExceptions: boolean) => {
    const out: TradePackage[] = [];
    for (const pkg of combos) {
      const outSalary = total(pkg);
      // Prefilter: only packages roughly in range of the target's salary.
      if (pkg.length > 0 && (outSalary < targetSalary * 0.4 || outSalary > targetSalary * 2.6)) continue;
      for (const sweet of wide ? [...fillerSets, ...closest(outSalary)] : fillerSets) {
        const inSalary = targetSalary + total(sweet);
        // Rough band sanity both directions before the full engine pass.
        if (pkg.length > 0 && inSalary > outSalary * 2 + 8_000_000) continue;
        if (!tryTrade(pkg, sweet, withExceptions)) continue;
        out.push({
          acquirer,
          seller,
          players: pkg.map((c) => toFinder(c, currentSalary(c))),
          sweeteners: sweet.map((c) => toFinder(c, currentSalary(c))),
          outSalary,
          inSalary,
          targetSalary,
          valueGiven: Math.round(pkg.reduce((s, c) => s + assetMeterValue(c), 0) * 10) / 10,
        });
        break; // first (smallest) sweetener set that works for this package
      }
    }
    return out;
  };

  // The quick search first, then the whole of the seller's roster, then the
  // exceptions, each only if the one before came up short.
  let found = search(false, false);
  if (found.length < (rules.enough ?? limit)) found = search(true, false);
  if (!found.length && rules.moves) found = search(true, true);
  const ranked = found.sort(
    (a, b) =>
      Math.abs(a.outSalary - a.inSalary) - Math.abs(b.outSalary - b.inSalary) ||
      a.valueGiven - b.valueGiven ||
      size(a) - size(b),
  );
  // The trade with the fewest players is on the list even when others fit the
  // salaries more closely.
  const top = ranked.slice(0, limit);
  const simplest = ranked.reduce<TradePackage | null>((a, b) => (!a || size(b) < size(a) ? b : a), null);
  if (simplest && !top.includes(simplest)) top[top.length - 1] = simplest;
  return top;
}

export interface LeagueOffer extends TradePackage {
  /** How the package's value compares to the target's (>1 = an overpay). */
  valueRatio: number;
}

/**
 * REVERSE finder: given a player, gather the best legal offer EACH other team
 * can make to acquire him. For every team we run the forward search, then keep
 * the package whose outgoing value best matches the target's — a fair offer,
 * preferring a modest overpay to a lowball — and rank the field by value
 * offered. Every returned offer has already passed the full CBA (both teams'
 * salary matching, aprons, aggregation), so any of them can be executed.
 */
export function findOffersForPlayer(
  data: LeagueData,
  targetId: string,
  maxPlayers = 3,
  capHolds: Record<string, number> = {},
  date?: string,
  rules: FinderRules = {},
): LeagueOffer[] {
  const target = data.contracts.find((c) => c.playerId === targetId);
  if (!target) return [];
  const seller = target.teamId;
  const targetValue = assetMeterValue(target);
  const offers: LeagueOffer[] = [];
  for (const acquirer of TEAM_IDS) {
    if (acquirer === seller) continue;
    const pkgs = findTradePackages(data, acquirer, targetId, maxPlayers, 12, capHolds, date, { ...rules, enough: 1 });
    if (!pkgs.length) continue;
    // The fairest package this team can make: value closest to the target's,
    // with ties (and near-ties) broken toward the slight OVERPAY a seller would
    // actually accept, then the tighter salary fit.
    const best = pkgs.reduce((a, b) => {
      const da = Math.abs(a.valueGiven - targetValue);
      const db = Math.abs(b.valueGiven - targetValue);
      if (Math.abs(da - db) > 0.15) return db < da ? b : a;
      if (Math.abs(a.valueGiven - b.valueGiven) > 0.05) return b.valueGiven > a.valueGiven ? b : a;
      return Math.abs(a.outSalary - a.inSalary) <= Math.abs(b.outSalary - b.inSalary) ? a : b;
    });
    offers.push({ ...best, valueRatio: targetValue > 0 ? best.valueGiven / targetValue : 1 });
  }
  return offers.sort((a, b) => b.valueGiven - a.valueGiven);
}
