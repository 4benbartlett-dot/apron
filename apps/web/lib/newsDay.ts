import {
  arrivalSalary,
  validateTrade,
  validateSigning,
  classifyTier,
  violatesStepien,
  teamSalary as engTeamSalary,
  type Contract,
  type TeamTradeSummary,
  type TpeUse,
  apronTeamSalary,
} from "@apron/cba-engine";
import {
  PENDING_TRADES,
  TRANSACTIONS,
  LEAGUE_RULINGS,
  PICK_RIGHTS,
  DATA_AS_OF,
  firstEncumbranceOf,
  hasAcquiredFirst,
  teamPossessive,
  getLeagueData,
  SPOTRAC_CAP_HITS_2026,
  transactionIso,
  type PendingTrade,
  type Transaction,
  type LeagueRuling,
  type RulingPenalty,
  TRADE_EXCEPTIONS,
} from "@apron/data";
import { maxSalaryTier, veteranExtensionMax, poisonPillValues } from "@apron/cba-engine";
import {
  BASE_CONTRACTS,
  C,
  applyMove,
  YEAR,
  currentSalary,
  leagueData,
  normName,
  teamMeta,
  teamProjection,
  feedStateOf,
  freeAgentsOf,
  tpeLedger,
  lockedFirstEncumbrance,
  projectedCap,
  experienceOf,
  TEAM_IDS, PICK_YEARS,
  SIM_DATE,
} from "@/lib/league";
import { rewind, isoDate } from "@/lib/replayRewind";
import { encodeTradeParam } from "@/lib/trade-share";
import { hardCapCause } from "@/lib/format";
import { dayBefore, daysBetween } from "@/lib/feedDate";
import {
  buildDocket,
  buildChecks,
  tradeConsequences,
  tierConsequence,
  type DocketTeam,
  type DocketCheck,
  type MoveConsequence,
} from "@/lib/docket";

// ---------------------------------------------------------------------------
// THE NEWS DAY — the most recent day the feed moved, run back through the
// engine as if someone had staged it themselves.
//
// Everything here is DERIVED. No hand-written blurb about a deal: the verdict
// comes from validateTrade / validateSigning against the sheet as it stood the
// night before, the rule implications come from the same tradeConsequences()
// the trade board uses, and the win numbers come from the same projection the
// team pages show. If the engine changes its mind about a move, the card
// changes with it — which is the only way this can stay true unattended.
//
// The pre-move sheet is rewind()'s job: undo everything the feed did after the
// day before, for the teams involved. That is what makes "Cleveland had
// $28.4M of room" a computed statement rather than a remembered one.
// ---------------------------------------------------------------------------

export interface WinShift {
  team: string;
  beforeWins: number;
  afterWins: number;
  beforeNrtg: number;
  afterNrtg: number;
}

export interface NewsMove {
  /** Stable across rebuilds — the dismissal key and the React key. */
  id: string;
  kind: "trade" | "signing" | "extension" | "ruling";
  date: string;
  /** "Aug 19" — for the strip. */
  dateLabel: string;
  headline: string;
  /** One line of plain context under the headline. */
  subhead: string;
  teams: string[];
  legal: boolean;
  /** Present while a trade is agreed and the league has not approved it: what
   * it is waiting on. Nobody in it has moved on the sheet. */
  agreed?: { status: string; sources: { outlet: string; url: string }[] };
  /** An agreed trade as a board link's token, so it can be played through. */
  boardToken?: string;
  /** Present on trades: the same docket the board and share card render. */
  docket?: DocketTeam[];
  /** Present on signings. */
  signing?: {
    player: string;
    team: string;
    years: number;
    total: number;
    y1: number;
    mechanism?: string;
  };
  /** Present on extensions of a contract still running: the new seasons. */
  extension?: {
    player: string;
    team: string;
    years: number;
    total: number;
    /** First new season and its salary. */
    start: string;
    y1: number;
  };
  /** Present on league rulings: what the league said, in its own words. The
   * checks on a ruling card are still computed — they read the pick ledger
   * after the penalty — but the penalty itself is quoted, not derived. */
  ruling?: {
    summary: string;
    findings: string[];
    penalties: { kind: RulingPenalty["kind"]; text: string }[];
    sources: { outlet: string; url?: string; note?: string }[];
    /** What happened after, dated — only what the data's date has reached. */
    updates: { dateLabel: string; text: string }[];
  };
  checks: DocketCheck[];
  consequences: MoveConsequence[];
  winShifts: WinShift[];
  /** The team the move moved most — where "so what" is answered. */
  focusTeam: string;
}

export interface NewsDay {
  date: string;
  dateLabel: string;
  moves: NewsMove[];
  /** Moves inside the window that did not make the cut — the rest live on /transactions. */
  more: number;
}

/* ----------------------------- feed parsing ------------------------------ */

const TEAM_FIX: Record<string, string> = {
  WSH: "WAS", GS: "GSW", NO: "NOP", NY: "NYK", SA: "SAS", PHO: "PHX", LA: "LAC",
};
const std = (code: string) => TEAM_FIX[code.toUpperCase()] ?? code.toUpperCase();
const isTeam = (code: string) => TEAM_IDS.includes(std(code));

export { dayBefore } from "@/lib/feedDate";

function label(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Split a trade clause's asset list without breaking on bracketed notes,
 * which contain their own " and " ("[least favorable of BKN/DAL pick]"). */
export function splitAssets(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let buf = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "[") depth++;
    if (ch === "]") depth--;
    if (depth === 0) {
      if (s.startsWith(" and ", i)) { parts.push(buf); buf = ""; i += 4; continue; }
      if (ch === "," && s[i + 1] === " ") { parts.push(buf); buf = ""; i += 1; continue; }
    }
    buf += ch;
  }
  parts.push(buf);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export interface Leg { from: string; to: string; asset: string; kind: "player" | "pick" | "cash" }

/** Every leg the prose enumerates. Multi-team rows carry the full ledger after
 * "as part of a N-team trade:", each row omitting only its OWN player leg —
 * so the union across a day's rows is the complete deal. */
export function parseLegs(detail: string): Leg[] {
  const tail = detail.split(/as part of a \d+-team trade:/i)[1];
  // A two-team row has no ledger — it says "Traded to X from Y for Z and cash".
  // Skipping it drops the cash, and cash is a row-I trigger that hard-caps the
  // sender at the SECOND apron. The Aug 14 Schröder deal is exactly this shape.
  if (!tail) return parseSimple(detail);
  const out: Leg[] = [];
  for (const clause of tail.split(";")) {
    const m = clause.trim().match(/^(.+?)\s*\(([A-Za-z]{2,4})\)\s*traded\s+(.+?)\s+to\s+(.+?)\s*\(([A-Za-z]{2,4})\)\s*$/);
    if (!m || !isTeam(m[2]!) || !isTeam(m[5]!)) continue;
    for (const raw of splitAssets(m[3]!)) {
      const asset = raw.replace(/^(a|an|the)\s+/i, "").trim();
      out.push({ from: std(m[2]!), to: std(m[5]!), asset, kind: classifyAsset(asset) });
    }
  }
  return out;
}

/** Where a clause's first " for " falls, outside any bracketed note: "[most
 * favorable of MEM, PHI and UTA for NOP]" has one of its own. -1 if none. */
function topLevelFor(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "[") depth++;
    else if (ch === "]") depth--;
    else if (depth === 0 && s.startsWith(" for ", i)) return i;
  }
  return -1;
}

/**
 * The picks and cash of a two-team row. The prose has two lists and they run
 * opposite ways: "Traded to PHX from NOP with A for B" sends A the way the
 * player went (NOP to PHX) and B back (PHX to NOP). Either list may be absent.
 *
 * Until the Dec 3, 2026 Green-Murray trade both lists were read as the
 * return. Murray's row, "with a 2032 2nd round pick and a 2033 2nd round pick
 * for Jalen Green and $3 million", put New Orleans' picks on Phoenix's
 * outgoing side as well as its incoming one, and the card read four picks,
 * two each way.
 */
function parseSimple(detail: string): Leg[] {
  const m = detail.match(
    /Traded to\s+(.+?)\s*\(([A-Za-z]{2,4})\)\s*from\s+(.+?)\s*\(([A-Za-z]{2,4})\)\s*(.*?)\s*$/,
  );
  if (!m || !isTeam(m[2]!) || !isTeam(m[4]!) || !m[5]) return [];
  const to = std(m[2]!);
  const from = std(m[4]!);
  const rest = ` ${m[5]!}`;
  let along = "";
  let back = "";
  if (rest.startsWith(" with ")) {
    const cut = topLevelFor(rest);
    along = cut < 0 ? rest.slice(6) : rest.slice(6, cut);
    back = cut < 0 ? "" : rest.slice(cut + 5);
  } else if (rest.startsWith(" for ")) back = rest.slice(5);
  else return [];
  const out: Leg[] = [];
  const take = (list: string, sender: string, receiver: string) => {
    for (const raw of splitAssets(list)) {
      const asset = raw.replace(/^(a|an|the)\s+/i, "").trim();
      const kind = classifyAsset(asset);
      // Only cash and picks are taken here: every player in the deal has a
      // row of his own.
      if (kind === "player") continue;
      out.push({ from: sender, to: receiver, asset, kind });
    }
  };
  take(along, from, to);
  take(back, to, from);
  return out;
}

const classifyAsset = (asset: string): Leg["kind"] =>
  /round pick|\bpick\b|future swaps?/i.test(asset)
    ? "pick"
    : /^\$?[\d,.]+(\s*(million|thousand))?$/i.test(asset) || /^cash/i.test(asset)
      ? "cash"
      : "player";

/** Dollars in a cash asset: "$3 million", "$1,000,000". Zero when the row
 * says only "cash", which is how most of them read. */
export function cashAmount(asset: string): number {
  const m = /^\$?([\d,.]+)\s*(million|thousand)?$/i.exec(asset.trim());
  if (!m) return 0;
  const n = Number(m[1]!.replace(/,/g, ""));
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * (/million/i.test(m[2] ?? "") ? 1_000_000 : /thousand/i.test(m[2] ?? "") ? 1_000 : 1));
}

const currentSalaryOf = (c: Contract) =>
  c.years.find((y) => y.leagueYear === YEAR)?.salary ?? 0;

const contractOf = (name: string): Contract | undefined =>
  BASE_CONTRACTS.find((c) => normName(c.playerName) === normName(name) && !c.deadMoney);

/* ------------------------------ projections ------------------------------ */

/**
 * Before and after for THIS move only. Both sheets are explicit, because
 * "after" is not today: measuring the Aug 19 trade against today's roster would
 * hand it credit for the Aug 20 signing as well. Each projection comes from the
 * same league-wide zero-sum apportionment, so the two are comparable.
 */
function winShifts(pre: Contract[], post: Contract[], teams: string[]): WinShift[] {
  return teams
    .map((team) => {
      const a = teamProjection(team, pre);
      const b = teamProjection(team, post);
      if (!a || !b) return null;
      return {
        team,
        beforeWins: a.projWins,
        afterWins: b.projWins,
        beforeNrtg: a.projNrtg,
        afterNrtg: b.projNrtg,
      };
    })
    .filter((x): x is WinShift => x != null)
    .sort((a, b) => b.afterWins - b.beforeWins - (a.afterWins - a.beforeWins));
}

const holdsOf = (pre: Contract[]) => (team: string) =>
  freeAgentsOf(pre)
    .filter((f) => f.priorTeam === team)
    .reduce((s, f) => s + f.hold, 0);

/* -------------------------------- trades --------------------------------- */

/** One real trade's card, for a test that needs a past day's (the feed only
 * shows the latest). */
export function buildTradeCard(rows: readonly Transaction[], iso: string): NewsMove | null {
  return buildTrade(rows, iso);
}

/** The card for a trade that is agreed and not official. It is judged on
 * today's sheet, which still has everyone on his old team. */
export function buildPendingCard(p: PendingTrade): NewsMove | null {
  const card = buildTrade(p.rows, p.agreed, true);
  return card && { ...card, id: `agreed-${p.id}`, agreed: { status: p.status, sources: p.sources } };
}

function buildTrade(rows: readonly Transaction[], iso: string, agreedOnly = false): NewsMove | null {
  // Each row's own prefix names the player and both ends of his leg; the
  // clause ledger (multi-team rows only) carries the picks and cash.
  // Every row repeats the same ledger, so the union has to be deduped or a
  // five-teamer's picks show up six times each.
  const legs: Leg[] = [];
  const seenLeg = new Set<string>();
  for (const r of rows)
    for (const l of parseLegs(r.detail)) {
      const k = `${l.from}>${l.to}:${l.asset}`;
      if (seenLeg.has(k)) continue;
      seenLeg.add(k);
      legs.push(l);
    }

  const movesByPlayer = new Map<string, { name: string; from: string; to: string }>();
  for (const r of rows) {
    const m = r.detail.match(/Traded to\s+(.+?)\s*\(([A-Za-z]{2,4})\)\s*from\s+(.+?)\s*\(([A-Za-z]{2,4})\)/);
    if (!m || !isTeam(m[2]!) || !isTeam(m[4]!)) continue;
    const k = normName(r.player);
    if (!movesByPlayer.has(k)) movesByPlayer.set(k, { name: r.player, from: std(m[4]!), to: std(m[2]!) });
  }
  // The row PREFIX and the clause ledger can disagree, and the ledger wins.
  // Tre Mann's row reads "Traded to Washington from Cleveland" — the feed
  // stacked two prefixes after Charlotte and Cleveland swapped him five days
  // earlier — while the ledger says plainly "Charlotte traded Tre Mann to
  // Washington." Believing the prefix hands Charlotte an incoming salary
  // against nothing outgoing and reads the whole deal as blocked.
  for (const l of legs) {
    if (l.kind !== "player") continue;
    const k = normName(l.asset);
    const mv = movesByPlayer.get(k);
    if (mv) { mv.from = l.from; mv.to = l.to; }
    else movesByPlayer.set(k, { name: l.asset, from: l.from, to: l.to });
  }

  const teams = [...new Set([...movesByPlayer.values()].flatMap((mv) => [mv.from, mv.to]))].sort();
  if (!teams.length) return null;
  let pre = agreedOnly ? BASE_CONTRACTS : rewind(BASE_CONTRACTS, dayBefore(iso), teams);
  let post = agreedOnly ? BASE_CONTRACTS : rewind(BASE_CONTRACTS, iso, teams);

  // Resolve each player on the sheet AS OF the deal, not today's. A player
  // waived a day later is a dead-money charge on today's sheet with no live
  // row to move — Konchar arrived in Minnesota Aug 29 and was stretched Aug
  // 30, and the Aug 29 docket had him missing from the incoming side.
  const liveOn = (sheet: Contract[], name: string) =>
    sheet.find((c) => normName(c.playerName) === normName(name) && !c.deadMoney);
  const players: { playerId: string; from: string; to: string }[] = [];
  for (const mv of movesByPlayer.values()) {
    const c = liveOn(post, mv.name) ?? contractOf(mv.name);
    // Two-ways and draft rights carry no cap salary, so they have no sheet row
    // to move. They belong to the deal but not to the cap ledger the docket is.
    if (!c) continue;
    players.push({ playerId: c.playerId, from: mv.from, to: mv.to });
  }
  if (!players.length) return null;
  if (agreedOnly) post = applyMove(pre, { kind: "trade", label: "", players: players.map((p) => ({ playerId: p.playerId, to: p.to })) });

  // A sign-and-trade is signed FIRST and traded in the same breath, so the
  // sheet it should be measured against has him already under contract on the
  // signing team. Rewound plainly he is a free agent worth $0, which makes the
  // acquirer look like it took back nothing. Art. VII §8(e) also exempts the
  // initial sign-and-trade from the Dec-15 freeze that otherwise locks a
  // just-signed free agent — without that, every S&T reads as blocked.
  const sntNames = new Set(
    TRANSACTIONS.filter((t) => isoDate(t.date) === iso && /Sign-and-Trade/i.test(t.detail)).map((t) =>
      normName(t.player),
    ),
  );
  if (sntNames.size) {
    pre = pre.map((c) => {
      if (!sntNames.has(normName(c.playerName)) || c.deadMoney) return c;
      const signed = post.find((x) => x.playerId === c.playerId);
      const mv = players.find((x) => x.playerId === c.playerId);
      return signed && mv
        ? { ...signed, teamId: mv.from, restriction: undefined, noAggregate: undefined }
        : c;
    });
  }
  const cash = legs
    .filter((l) => l.kind === "cash")
    .map((l) => ({ from: l.from, to: l.to, amount: cashAmount(l.asset) || 1 }));

  // Judged on the day it was made. Without the date, every contract carrying
  // a freeze reads as frozen whatever day it is, so from Dec. 15 on a real
  // trade of a player signed last summer would have been stamped Blocked.
  // One that is only agreed is judged today, as the board would.
  const trade = { teams, players, date: agreedOnly ? SIM_DATE : iso, ...(cash.length ? { cash } : {}) };
  let v = validateTrade(leagueData(pre), { ...trade, oneSum: true }, C);
  let appliedTpe: Record<string, TpeUse> | undefined;

  // A team that took back salary it plainly cannot match usually absorbed it
  // into a standing traded-player exception — the deal is real, so the
  // mechanism exists whether or not the feed's prose names it. Retry with the
  // team's largest sufficient TPE and say so on the card, the same inference
  // the Jul 19 Risacher replay documents. Only offered when one exception
  // covers the whole unmatched amount; a partial guess would be fiction.
  if (!v.legal) {
    const ledger = tpeLedger([]);
    const tpeUse: Record<string, TpeUse> = {};
    for (const t of v.teams) {
      const short = v.violations.some((x) => x.teamId === t.teamId && /take back at most/i.test(x.reason));
      if (!short) continue;
      // Which exception, when the ledger can say: a row whose original amount
      // less what is left is exactly the salary absorbed is the one the team
      // used. Oklahoma City took Clifford into the Wiggins exception (ESPN;
      // Spotrac's Thunder page), and the largest-first guess below had put
      // him in the Dort one.
      const recorded = TRADE_EXCEPTIONS.find(
        (r) => r.team === t.teamId && r.original != null && Math.abs(r.original - r.amount - t.incomingSalary) <= 1,
      );
      const slots = ledger[t.teamId] ?? [];
      const slot =
        (recorded && slots.find((sl) => sl.label === `${recorded.player} TPE`)) ?? slots.find((sl) => sl.amount >= t.incomingSalary);
      if (!slot) continue;
      tpeUse[t.teamId] = {
        amount: t.incomingSalary,
        preExisting: slot.preExisting,
        firstApronCap: slot.firstApronCap,
        ...(slot.signAndTrade ? { signAndTrade: true } : {}),
        label: slot.label,
      };

    }
    if (Object.keys(tpeUse).length) {
      const retry = validateTrade(leagueData(pre), { ...trade, tpeUse }, C);
      if (retry.legal) {
        v = retry;
        appliedTpe = tpeUse;
      }
    }
  }
  // No exception explains it: the engine may match a side in parts, which is
  // how the Clippers took Aaron Gordon and Zeke Nnaji on Dec 16, 2026.
  if (!v.legal) v = validateTrade(leagueData(pre), trade, C);
  const nameOf = (id: string) => pre.find((c) => c.playerId === id)?.playerName ?? id;
  const nameAfter = (id: string) => post.find((c) => c.playerId === id)?.playerName ?? nameOf(id);

  const salaryOf = (id: string, side: "to" | "from") => {
    const c = pre.find((x) => x.playerId === id);
    return c ? (side === "to" ? arrivalSalary(c, C, trade.date) : currentSalary(c)) : 0;
  };

  const docket = buildDocket(players, {}, v.teams, nameOf, salaryOf, appliedTpe);
  // Picks and cash aren't sheet rows, so buildDocket can't see them — append
  // them to the same ledger from the prose, on both legs.
  for (const l of legs) {
    if (l.kind === "player") continue;
    const stated = l.kind === "cash" ? cashAmount(l.asset) : 0;
    // A right to swap is not a pick changing hands; the bracketed note is
    // where the feed says which it is.
    const bare = l.asset.replace(/\s*\[.*?\]\s*/g, " ").trim();
    const text =
      l.kind === "cash"
        ? stated ? `${fmt(stated)} cash` : "Cash"
        : /\[[^\]]*right to swap/i.test(l.asset) ? bare.replace(/round pick$/i, "round swap") : bare;
    docket.find((d) => d.teamId === l.to)?.gets.push({ label: text, pick: true });
    docket.find((d) => d.teamId === l.from)?.sends.push({ label: text, pick: true });
  }

  const hasFirsts = legs.some((l) => l.kind === "pick" && /1st/i.test(l.asset));
  const checks = buildChecks({
    legal: v.legal,
    tpeUse: appliedTpe,
    involved: v.teams.filter((t) => t.incomingSalary > 0 || t.outgoingSalary > 0) as TeamTradeSummary[],
    violationReasons: v.violations.map((x) => x.reason),
    extraViolations: [],
    hasFirsts,
  });
  const consequences = tradeConsequences(v.teams, appliedTpe, holdsOf(pre), v.checks as never, (team) =>
    players.filter((p) => p.to === team).map((p) => nameOf(p.playerId)),
  );

  // Headline: the biggest incoming salary is the story, and the team that got
  // him is the subject. "Cleveland lands Peyton Watson" beats a team list.
  // Rank by the salary he carries AFTER the move, not before: a signed-and-
  // traded player is a free agent on the pre sheet and worth $0 there, which
  // would hand the headline to whoever else was biggest.
  const salaryAfter = (id: string) =>
    post.find((c) => c.playerId === id)?.years.find((y) => y.leagueYear === YEAR)?.salary ?? 0;
  const best = [...players].sort((a, b) => salaryAfter(b.playerId) - salaryAfter(a.playerId))[0]!;
  const headline = `${teamMeta(best.to).name} ${agreedOnly ? "agree to trade for" : "land"} ${nameAfter(best.playerId)}${
    agreedOnly ? "" : teams.length > 2 ? ` in a ${teams.length}-team deal` : ` from ${teamMeta(best.from).name}`
  }`;
  // The board's own picks: a pick is that team's unless the feed says "via".
  const ownPicks = legs
    .filter((l) => l.kind === "pick" && !/swap|via|\[/i.test(l.asset))
    .flatMap((l) => {
      const m = l.asset.match(/(20\d\d)\s+(1st|2nd)/);
      return m ? [{ id: `${l.from}|${m[1]}|${m[2] === "1st" ? 1 : 2}`, from: l.from, to: l.to }] : [];
    });
  const others = players.filter((p) => p.playerId !== best.playerId).length;
  const picks = legs.filter((l) => l.kind === "pick").length;

  return {
    id: `${iso}-trade-${teams.join("")}`,
    kind: "trade",
    date: iso,
    dateLabel: label(iso),
    headline,
    subhead: [
      `${teams.length} teams`,
      `${players.length} player${players.length === 1 ? "" : "s"}`,
      picks ? `${picks} pick${picks === 1 ? "" : "s"}` : null,
      others ? null : null,
    ]
      .filter(Boolean)
      .join(" · "),
    teams,
    legal: v.legal,
    docket,
    checks,
    consequences,
    winShifts: winShifts(pre, post, teams),
    focusTeam: best.to,
    // Only when the whole deal fits in the link.
    ...(agreedOnly && !cash.length && ownPicks.length === picks ? { boardToken: encodeTradeParam(teams, players, ownPicks) } : {}),
  };
}

/* ------------------------------- signings -------------------------------- */

/**
 * A deal agreed over a hard cap the team then cleared with its own later
 * moves — the Kuminga shape: reported Aug 26 at the taxpayer mid-level with
 * Minnesota short of the second-apron room to file it, then Josh Green to
 * Utah on Aug 29 and Konchar stretched on Aug 30. The signing stands once the
 * sheet fits; the card says what it took. Only salary-shedding moves are
 * named (outgoing players, waives), oldest first.
 */
function clearedSince(team: string, iso: string, hardCap: number): { moves: string; salary: number; room: number } | null {
  // A hard cap is tested on apron salary (Art. VII §2(e)).
  const salary = apronTeamSalary(leagueData(BASE_CONTRACTS), team, C);
  const room = hardCap - salary;
  if (room < 0) return null;
  const parts: string[] = [];
  const seen = new Set<string>();
  const later = TRANSACTIONS.filter((t) => {
    const d = isoDate(t.date);
    return d > iso && d <= DATA_AS_OF && (t.type === "Trade" || t.type === "Release") && t.detail.includes(`(${team})`);
  });
  for (const t of [...later].reverse()) {
    const k = `${t.type}|${normName(t.player)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const when = label(isoDate(t.date));
    if (t.type === "Trade") {
      const m = t.detail.match(/Traded to\s+(.+?)\s*\(([A-Za-z]{2,4})\)\s*from\s+(.+?)\s*\(([A-Za-z]{2,4})\)/);
      if (!m || std(m[4]!) !== team) continue;
      parts.push(`${t.player} to ${teamMeta(std(m[2]!)).name} (${when})`);
    } else {
      const by = t.detail.match(/(?:Waived|Released) by [^(]*\(([A-Za-z]{2,4})\)/i);
      if (!by || std(by[1]!) !== team) continue;
      parts.push(`${t.player} waived${/Stretch Provision/i.test(t.detail) ? " and stretched" : ""} (${when})`);
    }
  }
  if (!parts.length) return null;
  return { moves: list(parts), salary, room };
}

export function buildSigningCard(row: Transaction, iso: string): NewsMove | null {
  return buildSigning(row, iso);
}

function buildSigning(row: Transaction, iso: string): NewsMove | null {
  const teamM = row.detail.match(/with\s+[A-Za-z0-9 .'&-]+\(([A-Za-z]{2,4})\)/);
  const yearsM = row.detail.match(/(\d+)\s*year/);
  const totalM = row.detail.match(/\$\s*([\d.]+)\s*million/);
  if (!teamM || !totalM || !isTeam(teamM[1]!)) return null;
  const team = std(teamM[1]!);
  const c = contractOf(row.player);
  if (!c || c.teamId !== team) return null;

  const y1 = c.years.find((y) => y.leagueYear === YEAR)?.salary ?? 0;
  const pre = rewind(BASE_CONTRACTS, dayBefore(iso), [team]);
  const post = rewind(BASE_CONTRACTS, iso, [team]);
  const before = engTeamSalary(leagueData(pre), team, YEAR);
  const beforeApron = apronTeamSalary(leagueData(pre), team, C);
  const fa = freeAgentsOf(pre).find((f) => f.playerId === c.playerId);
  const isOwn = fa?.priorTeam === team;
  const v = validateSigning(before, y1, C, fa
    ? {
        isOwnFreeAgent: isOwn,
        yearsOfService: fa.yearsOfService,
        priorSalary: fa.lastSalary,
        birdStatus: isOwn ? fa.birdStatus : undefined,
      }
    : {});

  const after = engTeamSalary(leagueData(post), team, YEAR);
  const afterApron = apronTeamSalary(leagueData(post), team, C);
  const fs = feedStateOf(team);
  const checks: DocketCheck[] = [];
  const consequences: MoveConsequence[] = [];

  if (v.legal && v.mechanism) {
    checks.push({
      ok: true,
      text: `${team} can pay ${fmt(y1)} in year one — ${v.mechanism.label ?? v.mechanism.id}${
        isOwn && fa?.birdStatus ? ` (own free agent, ${fa.birdStatus.replace("_", "-")} rights)` : ""
      }`,
    });
  } else if (!v.legal) {
    checks.push({ ok: false, text: v.reason ?? "No mechanism on this team's books reaches this salary." });
  }
  checks.push({
    ok: true,
    text: `${team} moves from ${fmt(before)} (${tierLabel(before)}) to ${fmt(after)} (${tierLabel(after)})`,
  });

  // The rule implication that actually bites in August: a hard cap already on
  // the books, and whether this deal clears it.
  if (Number.isFinite(fs.hardCap)) {
    const room = fs.hardCap - afterApron;
    const cause = hardCapCause(fs.hardCapSource) ? ` from ${hardCapCause(fs.hardCapSource)}` : "";
    const cleared = room < 0 ? clearedSince(team, iso, fs.hardCap) : null;
    if (room >= 0) {
      checks.push({ ok: true, text: `Fits under the ${fmt(fs.hardCap)} hard cap${cause} with ${fmt(room)} to spare` });
      // A fit by a whisker on THIS sheet, which reads a couple of million
      // light of the trackers that count unlikely bonuses, is a fit the
      // reporting may not have seen. When the team went and opened real room
      // anyway, say so: Kuminga fit by $56K here and Minnesota still moved
      // Josh Green and stretched Konchar to get under the line for real.
      const opened = room < 1_000_000 ? clearedSince(team, iso, fs.hardCap) : null;
      if (opened)
        consequences.push({
          team,
          severity: "note",
          text: `A fit by ${fmt(room)}; ${teamMeta(team).name} then opened real room with ${opened.moves} — ${fmt(opened.room)} under the line today.`,
        });
    } else if (cleared) {
      // Over the line the day it was reported, under it today by the team's
      // own hand. The stamp follows the sheet as it stands, and the receipt
      // keeps the sequence: agreed first, room second.
      checks.push({
        ok: true,
        text: `${fmt(-room)} over the ${fmt(fs.hardCap)} hard cap${cause} as reported on ${label(iso)}; cleared since by ${cleared.moves} — the sheet reads ${fmt(cleared.salary)} today, ${fmt(cleared.room)} under`,
      });
      consequences.push({
        team,
        severity: "note",
        text: `Agreed before the room existed: ${teamMeta(team).name} opened it with ${cleared.moves}.`,
      });
    } else {
      checks.push({
        ok: false,
        text: `${fmt(-room)} OVER the ${fmt(fs.hardCap)} hard cap${cause} — the deal is agreed, and something has to clear before it can be filed`,
      });
      consequences.push({
        team,
        severity: "cap",
        text: `${team} are ${fmt(-room)} over their own hard cap. The deal cannot be filed until they clear the room.`,
      });
      // What clears it, in one line. The sourcing and the arithmetic live in
      // feed-team-state.json where they belong; a reader wants the way out.
      if (fs.pendingRelief?.short)
        consequences.push({ team, severity: "note", text: fs.pendingRelief.short });
    }
  }

  // The verdict is the WHOLE receipt, not just the signing mechanism. Harden's
  // deal is textbook Bird rights and still cannot be filed, because the hard
  // cap his team took on the day before does not have room for it. A card that
  // stamped that "legal" while printing a red x underneath would be arguing
  // with itself.
  const legal = v.legal && checks.every((k) => k.ok);
  // Crossing a line is the story. DeRozan's minimum moved Denver from the first
  // apron to the second, which costs them aggregation, cash, every mid-level
  // and the freeze on a future first — none of which is visible in "$223.3M".
  // Only said when the signing is what crossed it.
  // Read on apron salary, which is what the lines are drawn against.
  const beforeTier = classifyTier(beforeApron, C);
  const afterTier = classifyTier(afterApron, C);
  if (afterTier !== beforeTier) {
    const crossed = tierConsequence(team, afterTier);
    if (crossed) consequences.push(crossed);
  }

  // The other side of a buyout. Klay Thompson's Miami deal is only half the
  // transaction — Dallas is carrying $7.66M of dead money for a player who is
  // now in the Eastern Conference, and the signing card is the only place that
  // pairing shows up.
  const waive = TRANSACTIONS.find(
    (x) =>
      x.type === "Release" &&
      normName(x.player) === normName(row.player) &&
      isoDate(x.date) <= iso &&
      isoDate(x.date) >= dayBefore(dayBefore(dayBefore(iso))),
  );
  if (waive) {
    const dead = BASE_CONTRACTS.find(
      (x) => x.deadMoney && normName(x.playerName) === normName(row.player),
    );
    const fromM = waive.detail.match(/(?:Waived|Released) by [^(]*\(([A-Za-z]{2,4})\)/i);
    const fromTeam = fromM && isTeam(fromM[1]!) ? std(fromM[1]!) : null;
    if (fromTeam && dead)
      consequences.push({
        team: fromTeam,
        severity: "cap",
        text: `${teamMeta(fromTeam).name} still carry ${fmt(currentSalaryOf(dead))} in dead money from the ${/buyout/i.test(waive.detail) ? "buyout" : "waive"}, against both their cap and their apron.`,
      });
  }

  const years = yearsM ? Number(yearsM[1]) : c.years.filter((y) => y.leagueYear >= YEAR).length;
  const total = Number(totalM[1]) * 1e6;
  return {
    id: `${iso}-sign-${normName(row.player).replace(/\s/g, "")}`,
    kind: "signing",
    date: iso,
    dateLabel: label(iso),
    headline: `${row.player} ${isOwn ? "re-signs with" : "signs with"} ${teamMeta(team).name}`,
    subhead: `${years} year${years === 1 ? "" : "s"} · ${fmt(total)} · ${fmt(y1)} in ${YEAR}`,
    teams: [team],
    legal,
    signing: { player: row.player, team, years, total, y1, mechanism: v.mechanism?.id },
    checks,
    consequences,
    winShifts: winShifts(pre, post, [team]),
    focusTeam: team,
  };
}

const fmt = (n: number) =>
  `$${(n / 1e6).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`;
const tierLabel = (salary: number) => classifyTier(salary, C).replace(/_/g, " ");

/* ------------------------------- extensions ------------------------------ */

/** The base sheet's own row — before any feed pass — says whether a player
 * was under contract for this season when his "extension" row landed. */
const RAW_CURRENT = new Set(
  getLeagueData()
    .contracts.filter((c) => c.years.some((y) => y.leagueYear === YEAR && y.salary > 0))
    .map((c) => normName(c.playerName)),
);

/** An "extension" row for a player already under contract this season — not
 * a free agent re-signing the feed happens to label an extension. */
export const isExtensionRow = (t: Transaction) =>
  (t.type === "Signing" || t.type === "Re-sign" || t.type === "Extension") &&
  /extension/i.test(t.detail) &&
  RAW_CURRENT.has(normName(t.player));

/**
 * An extension changes nothing on this season's sheet, so the engine's cap
 * verdict is beside the point; what it can rule on is the shape of the deal
 * (Art. VII §7): how many seasons, whether year one clears the ceiling, and
 * what the extension does to the player's trade value in the meantime — the
 * poison pill on a rookie-scale extension (§8(g)), the six-month freeze on a
 * veteran one that outruns extend-and-trade limits (§8(f)).
 */
export function buildExtensionCard(row: Transaction, iso: string): NewsMove | null {
  const teamM = row.detail.match(/with\s+[A-Za-z0-9 .'&-]+\(([A-Za-z]{2,4})\)/);
  const yearsM = row.detail.match(/(\d+)\s*year/);
  const totalM = row.detail.match(/\$\s*([\d.]+)\s*million/);
  if (!teamM || !yearsM || !totalM || !isTeam(teamM[1]!)) return null;
  const team = std(teamM[1]!);
  const c = contractOf(row.player);
  if (!c || c.teamId !== team) return null;
  const n = Number(yearsM[1]);
  const total = Math.round(Number(totalM[1]) * 1e6);
  const seasons = [...c.years].filter((y) => y.salary > 0).sort((a, b) => a.leagueYear.localeCompare(b.leagueYear));
  // If the sheet already carries the new seasons (their sum is the reported
  // total), read them; otherwise lay the total out at 8% raises from the
  // season after the current deal ends.
  const tail = seasons.slice(-n);
  // Booked seasons sum to the reported total within rounding — or, where they
  // are estimates of a percent-of-cap deal (Wembanyama's, Mitchell's), within
  // the few percent a cap projection misses by.
  const tol = tail.some((y) => y.estimated) ? 0.03 : 0.01;
  const booked = tail.length === n && Math.abs(tail.reduce((s, y) => s + y.salary, 0) - total) < total * tol;
  const lastCurrent = booked ? seasons[seasons.length - n - 1] : seasons[seasons.length - 1];
  const startYear = lastCurrent ? Number(lastCurrent.leagueYear.slice(0, 4)) + 1 : Number(YEAR.slice(0, 4)) + 1;
  const start = `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
  const y1 = booked ? tail[0]!.salary : Math.round(total / (n + (0.08 * n * (n - 1)) / 2));
  const newSalaries = booked ? tail.map((y) => y.salary) : Array.from({ length: n }, (_, k) => Math.round(y1 * (1 + 0.08 * k)));
  const current = c.years.find((y) => y.leagueYear === YEAR)?.salary ?? 0;
  const yos = experienceOf(c.playerId);
  // A player still on a Rookie Scale Contract — a FIRST-round pick's —
  // extends under §7(b); everyone else under §7(a). Spotrac's contract type
  // says which (RK-1ST vs RK-2ND), and it beats the feed's prose: the feed
  // called Pelle Larsson's a "Rookie Scale contract extension", but he was the
  // 44th pick of 2024 on a second-round deal, and Hoops Rumors counts four
  // rookie-scale extensions this year, not five. No poison pill for him.
  const spotracType = SPOTRAC_CAP_HITS_2026[normName(row.player)]?.type ?? "";
  const rookieScale = /^RK-1ST$/i.test(spotracType)
    ? true
    : /^RK-2ND$/i.test(spotracType) || /VET|FA|S&T|ROS/i.test(spotracType)
      ? false
      : /rookie/i.test(row.detail) || (yos <= 4 && current < C.maxSalary["0-6"] * 0.4);
  const priorFinal = lastCurrent?.salary ?? current;
  // Seasons the extended contract covers counted from the day it is signed —
  // what §8(e)(2) and §8(f)(i) count: what is left of the current deal, plus
  // the new ones. (Counting past seasons made every extension look longer.)
  const currentLeft = c.years.filter((y) => y.leagueYear >= YEAR && y.salary > 0).length - (booked ? n : 0);
  const covers = n + Math.max(0, currentLeft);
  const estimated = booked && tail.some((y) => y.estimated);

  const checks: DocketCheck[] = [];
  const consequences: MoveConsequence[] = [];
  checks.push({
    ok: true,
    text: `${n} new season${n === 1 ? "" : "s"} from ${start}: ${fmt(y1)} in year one, ${fmt(total)} in all${booked ? "" : " (8% raises assumed)"}. Nothing moves on the ${YEAR} sheet — he is still on ${fmt(current)} this season.`,
  });
  if (rookieScale) {
    const cap = projectedCap(start);
    const max = Math.round(cap * 0.25);
    const okYears = n <= 5;
    checks.push({
      ok: okYears,
      text: okYears
        ? `${n} seasons is inside the rookie-scale extension limit (five, with the fifth as a designated player, Art. VII §7(a)(2)).`
        : `${n} seasons is more than a rookie-scale extension allows (five, Art. VII §7(a)(2)).`,
    });
    checks.push({
      ok: y1 <= max + 1,
      text: `${fmt(y1)} in ${start} is ${y1 <= max + 1 ? "under" : "over"} the 25% maximum for a player off his rookie scale — ${fmt(max)} on a ${start} cap projected at ${fmt(cap)}.`,
    });
    const pill = poisonPillValues(current, newSalaries);
    consequences.push({
      team,
      severity: "restrict",
      text: `Until the extension takes effect, a team absorbing him into cap room counts ${fmt(pill.acquiringValue)}, the average of this season and the new years (the poison pill, Art. VII §8(g)). A team matching salaries takes him at his ${fmt(current)}.`,
    });
  } else {
    // The ceiling is measured in the season the extension STARTS: its max tier
    // is a share of THAT season's cap, at the service he will have by then.
    // Read against this season's cap, Donovan Mitchell's 35%-of-cap extension
    // ($61.6M in 2027-28, Spotrac's estimate on a projected $176M cap) looked
    // $9M over a ceiling built from 2026-27's cap and his ninth-year tier.
    const yearsAhead = startYear - Number(YEAR.slice(0, 4));
    const capAtStart = projectedCap(start);
    const cAtStart = {
      ...C,
      salaryCap: capAtStart,
      maxSalary: { "0-6": Math.round(capAtStart * 0.25), "7-9": Math.round(capAtStart * 0.3), "10+": Math.round(capAtStart * 0.35) },
    };
    const max = veteranExtensionMax(priorFinal, yos + yearsAhead, cAtStart);
    const okYears = n <= 4;
    checks.push({
      ok: okYears,
      text: okYears
        ? `${n} new season${n === 1 ? "" : "s"} is inside the veteran extension limit (four new seasons, five in all with the current one, Art. VII §7(a)(1)).`
        : `${n} new seasons is more than a veteran extension allows (four, Art. VII §7(a)(1)).`,
    });
    checks.push({
      ok: y1 <= max + 1,
      text: `${fmt(y1)} in ${start} is ${y1 <= max + 1 ? "under" : "over"} his extension ceiling of ${fmt(max)} (Art. VII §7(a)).`,
    });
    // §8(f)(i): an extension is frozen for six months if it covers five
    // seasons, or if its first year or its raises exceed what an extension
    // signed to be traded could carry (§8(e)(2) → §7(a)(3)(iii)(B) and
    // §5(a)(4)): a first year over the greater of 120% of his final Regular
    // Salary and 120% of the Estimated Average Player Salary, or a raise or
    // decline of more than 5% of the first year.
    const regularFinal = priorFinal - (lastCurrent?.likelyBonus ?? 0);
    const etLimit = Math.max(regularFinal * 1.2, C.estimatedAverageSalary * 1.2);
    const steps = newSalaries.slice(1).map((v, k) => Math.abs(v - newSalaries[k]!));
    const raiseOk = steps.every((d) => d <= newSalaries[0]! * 0.05 + 1);
    const reasons = [
      covers >= 5 ? `it covers ${covers} seasons from the day it was signed` : null,
      y1 > etLimit + 1 ? `${fmt(y1)} in year one is over the ${fmt(etLimit)} an extend-and-trade allows` : null,
      !raiseOk ? `its raises run past 5% of the first year` : null,
    ].filter(Boolean) as string[];
    const onlyRaises = reasons.length === 1 && !raiseOk;
    if (reasons.length && estimated && onlyRaises) {
      consequences.push({
        team,
        severity: "note",
        text: `If his raises top 5% a year, he can't be traded for six months (Art. VII §8(f)(i)); the exact raises haven't been reported.`,
      });
    } else {
      consequences.push({
        team,
        severity: reasons.length ? "restrict" : "note",
        text: reasons.length
          ? `He cannot be traded for six months: ${list(reasons)} (Art. VII §8(f)(i)).`
          : `Inside extend-and-trade limits — ${covers} seasons from signing, ${fmt(y1)} in year one, raises within 5% — so the extension carries no trade freeze (Art. VII §8(f)(i)).`,
      });
    }

    // §8(f)(i), second sentence: a team that acquired the player by trade in
    // the last six months may extend him only inside those same limits. Kawhi
    // Leonard was a Raptor for eight days when he extended — two new seasons,
    // a 5% raise, $56.1M against a $60.4M ceiling — which is why it could
    // happen at all.
    const acquired = TRANSACTIONS.filter(
      (t) =>
        t.type === "Trade" &&
        normName(t.player) === normName(row.player) &&
        new RegExp(`^Traded to [^(]*\\(${team}\\)`).test(t.detail) &&
        transactionIso(t.date) <= iso,
    )
      .map((t) => transactionIso(t.date))
      .sort()
      .pop();
    if (acquired) {
      const [y, m, d] = acquired.split("-").map(Number);
      const until = new Date(Date.UTC(y!, m! - 1 + 6, d!)).toISOString().slice(0, 10);
      if (iso < until) {
        checks.push({
          ok: reasons.length === 0,
          text: reasons.length === 0
            ? `Acquired by trade on ${label(acquired)}, inside six months of this deal — allowed because it stays within extend-and-trade limits (Art. VII §8(f)(i)).`
            : `Acquired by trade on ${label(acquired)}, inside six months — a team may not give a player it just traded for an extension beyond extend-and-trade limits, and this one is (Art. VII §8(f)(i)).`,
        });
      }
    }
  }
  const legal = checks.every((k) => k.ok);
  return {
    id: `${iso}-ext-${normName(row.player).replace(/\s/g, "")}`,
    kind: "extension",
    date: iso,
    dateLabel: label(iso),
    headline: `${row.player} extends with ${teamMeta(team).name}`,
    subhead: `${n} year${n === 1 ? "" : "s"} · ${fmt(total)} · ${fmt(y1)} in ${start}`,
    teams: [team],
    legal,
    extension: { player: row.player, team, years: n, total, start, y1 },
    checks,
    consequences,
    winShifts: [],
    focusTeam: team,
  };
}

/* -------------------------------- rulings -------------------------------- */

/** "2030, 2031, 2032 and 2033" */
const list = (xs: (string | number)[]) =>
  xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

/**
 * A league ruling, rendered the way a move is: the penalty as the league
 * stated it, and underneath it the one thing this site can add — the pick
 * ledger AFTER the penalty, read from the same data the trade board reads.
 * Which firsts are still there, which years are uncovered, and whether the
 * Stepien rule now stands between the team and its next pick trade are all
 * computed; nothing about the ledger is copied from a press release.
 */
export function buildRulingCard(r: LeagueRuling): NewsMove {
  const team = r.team;
  const name = teamMeta(team).name;
  const forfeits = r.penalties.filter(
    (p): p is Extract<RulingPenalty, { kind: "pick_forfeiture" }> => p.kind === "pick_forfeiture",
  );
  const checks: DocketCheck[] = [];
  const consequences: MoveConsequence[] = [];

  if (forfeits.length) {
    const firsts = forfeits.filter((f) => f.round === 1);
    checks.push({
      ok: true,
      text: `Forfeited: ${list(
        firsts.map((f) => (f.origin === team ? `the ${f.year} first` : `${teamPossessive(teamMeta(f.origin).name)} ${f.year} first`)),
      )}${firsts.some((f) => f.origin !== team) ? " — an acquired pick does not go back to the team that sent it" : ""}.`,
    });

    // The ledger, year by year, from the same encumbrance + holdings data the
    // board's pick chips use.
    const rows = PICK_YEARS.map((y) => {
      const enc = firstEncumbranceOf(team, y);
      const acquired = (PICK_RIGHTS[team]?.holdings ?? [])
        .filter((h) => h.round === 1 && h.year === y && hasAcquiredFirst(team, y) && h.kind === "outright" && !h.forfeited && h.origin && h.origin !== team)
        .map((h) => h.origin!);
      const ownCovers = !enc || enc.status === "swap";
      return { y, enc, acquired, covered: ownCovers || acquired.length > 0 };
    });
    const kept = rows.flatMap((row) => {
      const out: string[] = [];
      if (!row.enc) out.push(`${row.y} own`);
      else if (row.enc.status === "swap") out.push(`${row.y} own (${row.enc.counterparty} holds a swap)`);
      for (const o of row.acquired) out.push(`${teamPossessive(teamMeta(o).name)} ${row.y}`);
      return out;
    });
    const owed = rows
      .filter((row) => row.enc && row.enc.status !== "swap" && row.enc.status !== "forfeited")
      .map((row) => `${row.y} to ${row.enc!.counterparty}`);
    checks.push({
      ok: true,
      text: `Firsts still on the ledger: ${kept.length ? list(kept) : "none"}${owed.length ? `. Already owed away: ${list(owed)}` : ""}.`,
    });

    const uncovered = rows.filter((row) => !row.covered).map((row) => row.y);
    const violates = violatesStepien(uncovered);
    // Which acquired firsts are load-bearing: remove one and Stepien fails.
    const loadBearing = rows
      .filter((row) => row.covered && row.enc && row.enc.status !== "swap" && row.acquired.length === 1)
      .filter((row) => violatesStepien([...uncovered, row.y]))
      .map((row) => `${teamPossessive(teamMeta(row.acquired[0]!).name)} ${row.y}`);
    checks.push({
      ok: true,
      text: violates
        ? `Years without a first: ${list(uncovered)} — consecutive drafts already uncovered, so under the Stepien rule ${name} cannot trade a first until a covered year is restored.`
        : `Years without a first: ${list(uncovered)} — never two in a row, so the Stepien rule still lets ${name} trade a first${
            loadBearing.length ? `. ${list(loadBearing)} ${loadBearing.length === 1 ? "is what keeps" : "are what keep"} it that way: trading ${loadBearing.length === 1 ? "it" : "either"} would leave consecutive drafts uncovered` : ""
          }.`,
    });
    if (!loadBearing.length && !violates && uncovered.length)
      consequences.push({ team, severity: "note", text: `Forfeited years count as years without a first; the league hasn't said otherwise.` });
    else if (loadBearing.length)
      consequences.push({
        team,
        severity: "restrict",
        text: `${list(loadBearing)} ${loadBearing.length === 1 ? "is" : "are"} locked in practice: the board will block any trade that sends ${loadBearing.length === 1 ? "it" : "one"} out.`,
      });
  }
  // A contract the league cut short stays on the books for the seasons it
  // takes away. What those come to with the rest of the team's dead money is
  // read off the sheet.
  const amended = r.penalties.filter((p): p is Extract<RulingPenalty, { kind: "contract" }> => p.kind === "contract");
  for (const p of amended) {
    const seasons = Object.keys(p.charges).sort();
    const dead = seasons.map((y) =>
      BASE_CONTRACTS.filter((c) => c.teamId === team && c.deadMoney).reduce((sum, c) => sum + (c.years.find((x) => x.leagueYear === y)?.salary ?? 0), 0),
    );
    const own = BASE_CONTRACTS.find((c) => c.playerId === p.playerId && c.teamId === team && !c.deadMoney);
    checks.push({
      ok: true,
      text: `Nothing changes on the ${teamPossessive(name)} ${YEAR} cap sheet${own ? `, where ${p.person} still counts ${fmt(currentSalary(own))}` : ""}. After that he is dead money: ${list(
        seasons.map((y) => `${fmt(p.charges[y]!)} in ${y}`),
      )}.`,
    });
    checks.push({
      ok: true,
      text: `With what the team already owed players it waived, dead money is ${list(seasons.map((y, i) => `${fmt(dead[i]!)} in ${y}`))}.`,
    });
  }
  if (!amended.length)
    checks.push({
      ok: true,
      text: `No cap-sheet change for ${name}: a fine is not team salary, and the suspensions sit outside the CBA's cap machinery.`,
    });

  for (const p of r.penalties) {
    if (p.kind === "pick_forfeiture") continue;
    consequences.push({
      team,
      severity: p.kind === "fine" ? "cap" : p.kind === "suspension" ? "restrict" : "note",
      text: p.text,
    });
  }

  const fine = r.penalties.find((p): p is Extract<RulingPenalty, { kind: "fine" }> => p.kind === "fine");
  const suspended = r.penalties.filter((p): p is Extract<RulingPenalty, { kind: "suspension" }> => p.kind === "suspension");
  const years = forfeits.map((f) => f.year).sort((a, b) => a - b);
  const subhead = [
    forfeits.length
      ? `${forfeits.length} first${forfeits.length === 1 ? "" : "s"}${years.length > 1 ? `, ${years[0]}–${years[years.length - 1]}` : years.length ? `, ${years[0]}` : ""}`
      : null,
    fine ? `${fmt(fine.amount)} fine` : null,
    suspended.length ? `${list(suspended.map((s) => s.person.split(" ").slice(-1)[0]!))} suspended` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const others = [...new Set(forfeits.map((f) => f.origin).filter((o) => o !== team))];

  return {
    id: r.id,
    kind: "ruling",
    date: r.date,
    dateLabel: label(r.date),
    headline: r.headline,
    subhead,
    teams: [team, ...others],
    legal: true,
    ruling: {
      summary: r.summary,
      findings: r.findings,
      penalties: r.penalties.map((p) => ({ kind: p.kind, text: p.text })),
      sources: r.sources.map((s) => ({ outlet: s.outlet, url: s.url, note: s.note })),
      updates: (r.updates ?? [])
        .filter((u) => u.date <= DATA_AS_OF)
        .map((u) => ({ dateLabel: label(u.date), text: u.text })),
    },
    checks,
    consequences,
    winShifts: [],
    focusTeam: team,
  };
}

/* -------------------------------- the day -------------------------------- */

/** Rows worth leading with: real trades and contracts with dollar terms. */
function significant(t: Transaction): boolean {
  if (t.type === "Trade") return true;
  if (t.type !== "Signing" && t.type !== "Re-sign") return false;
  if (/Two-Way|Exhibit|as head coach|as an assistant/i.test(t.detail)) return false;
  if (/via Offer Sheet/i.test(t.detail) && /right to match/i.test(t.detail)) return false;
  return /\$\s*[\d.]+\s*million/i.test(t.detail);
}

/**
 * The newest day the feed did something worth reading, with every move on it.
 *
 * Cached at module scope: it is pure over data that only changes on a rebuild,
 * and the trade replay is not free.
 *
 * NEVER THROWS. This runs in the root layout, so an unhandled parse error here
 * would 500 every page on the site — the trade machine, the cap sheets, all of
 * it — because a wire feed changed a word. The news is the least important
 * thing on the page and it does not get to take the rest down: on any failure
 * the strip simply does not render, and the reason goes to the server log where
 * the next data refresh will surface it.
 */
let cached: NewsDay | null | undefined;
export function latestNewsDay(): NewsDay | null {
  if (cached !== undefined) return cached;
  try {
    cached = compute();
  } catch (err) {
    console.error("[newsDay] could not build the news card; hiding it:", err);
    cached = null;
  }
  return cached;
}

function compute(): NewsDay | null {
  // A trade that is agreed leads until it is official or off.
  const agreed = PENDING_TRADES.map((p) => attempt(() => buildPendingCard(p), `agreed trade ${p.id}`)).filter((m): m is NewsMove => !!m);
  const dated = TRANSACTIONS.map((t) => ({ t, iso: isoDate(t.date) })).filter((x) => x.iso && significant(x.t));
  // League rulings are news days too — never stamped ahead of the roster data.
  const rulings = LEAGUE_RULINGS.filter((r) => r.date <= DATA_AS_OF);
  if (!dated.length && !rulings.length) return null;
  const days = [...new Set([...dated.map((x) => x.iso), ...rulings.map((r) => r.date)])].sort().reverse();

  // The newest day the feed moved, plus earlier move-days behind it while the
  // story is still thin, bounded to a week. An offseason breaks in clusters and
  // the pieces explain each other — the Harden signing is only legible next to
  // the sign-and-trade that hard-capped Cleveland the day before — but late
  // August goes quiet for days at a time, and an earlier version of this walk
  // required CONSECUTIVE dates. One empty Monday and the card fell back to a
  // single two-way signing while a Klay Thompson buyout sat two days behind it.
  // Days without moves are skipped; the LOOKBACK is what stops this becoming a
  // rolling digest.
  const LOOKBACK_DAYS = 6;
  const oldest = new Date(`${days[0]!}T12:00:00Z`);
  oldest.setUTCDate(oldest.getUTCDate() - LOOKBACK_DAYS);
  const floor = oldest.toISOString().slice(0, 10);
  const window: string[] = [days[0]!];
  for (let i = 1; i < days.length; i++) {
    if (countMoves(window) >= 3) break;
    if (days[i]! < floor) break;
    window.push(days[i]!);
  }
  const rows = dated.filter((x) => window.includes(x.iso)).map((x) => x.t);
  const iso = window[0]!;

  // Per-move isolation: one deal the prose cannot express must not cost the
  // reader the others that parsed cleanly.
  const moves: NewsMove[] = [];
  for (const r of rulings) {
    if (!window.includes(r.date)) continue;
    const m = attempt(() => buildRulingCard(r), `ruling ${r.id}`);
    if (m) moves.push(m);
  }
  for (const [key, g] of tradeGroups(rows)) {
    const m = attempt(() => buildTrade(g, key.split("|")[0]!), `trade ${key}`);
    if (m) moves.push(m);
  }
  // A sign-and-trade's signing row is already told by the trade card.
  const inTrades = new Set(moves.flatMap((m) => m.docket ?? []).flatMap((d) => [...d.gets, ...d.sends]).map((l) => normName(l.label)));
  // The feed reports a deal twice — "Agreed to…" when it breaks and "Signed a…"
  // when it is filed — and both can land inside the window. That is one piece
  // of news, and the newest row is the one that is true. TRANSACTIONS is
  // newest-first, so the first row per player wins.
  const toldSigning = new Set<string>();
  for (const r of rows) {
    if (r.type === "Trade") continue;
    const k = normName(r.player);
    if (/Sign-and-Trade/i.test(r.detail) || inTrades.has(k) || toldSigning.has(k)) continue;
    toldSigning.add(k);
    const m = isExtensionRow(r)
      ? attempt(() => buildExtensionCard(r, isoDate(r.date)), `extension ${r.player}`)
      : attempt(() => buildSigning(r, isoDate(r.date)), `signing ${r.player}`);
    if (m) moves.push(m);
  }
  if (!moves.length) return null;
  // Newest first; on the same day a league ruling leads, then the biggest
  // projection swing — that is what makes one of them the lede.
  const lede = (m: NewsMove) => (m.kind === "ruling" ? 1 : 0);
  moves.sort((a, b) =>
    a.date === b.date ? lede(b) - lede(a) || swing(b) - swing(a) : b.date.localeCompare(a.date),
  );
  moves.unshift(...agreed);
  // The strip and the board show the day's news, not the day's ledger. July
  // 6 had twenty-odd deals and a page that led with all of them buried the
  // team picker; the rest are one tap away on /transactions.
  const MAX_CARDS = 4;
  const newest = moves[0]!.date > iso ? moves[0]!.date : iso;
  return { date: newest, dateLabel: label(newest), moves: moves.slice(0, MAX_CARDS), more: Math.max(0, moves.length - MAX_CARDS) };
}

/**
 * One deal per date + set of teams: a five-teamer's seven rows are one move,
 * not seven, and two unrelated same-day trades stay separate. Used both to
 * size a candidate window and to build it, so the two can never disagree.
 */
export function tradeGroups(rows: readonly Transaction[]): Map<string, Transaction[]> {
  // Bucket by the SET OF TEAMS in the prose. That is the deal's fingerprint:
  // a five-team set belongs to one transaction, and the two-team CLE/CHA swap
  // that moved Schröder in August is a different set from the five-teamer that
  // moved him again.
  const byTeams = new Map<string, Transaction[]>();
  for (const r of rows) {
    if (r.type !== "Trade") continue;
    const codes = [...r.detail.matchAll(/\(([A-Za-z]{2,4})\)/g)]
      .map((m) => std(m[1]!))
      .filter((c) => TEAM_IDS.includes(c));
    const key = [...new Set(codes)].sort().join("-");
    byTeams.set(key, [...(byTeams.get(key) ?? []), r]);
  }

  // A deal is reported over DAYS, not on one. Spotrac files the five-teamer
  // under Aug 19, then republishes most of its legs under Aug 20 — leaving
  // Whitmore and Strus on the older date and everyone else on the newer one.
  // Keyed on the date, that is two cards for one transaction. So within a team
  // set, rows stay together until there is a real gap between them; the same
  // two clubs trading again weeks later starts a new deal.
  const MAX_GAP_DAYS = 2;
  const out = new Map<string, Transaction[]>();
  for (const [teams, group] of byTeams) {
    const sorted = [...group].sort((a, b) => isoDate(a.date).localeCompare(isoDate(b.date)));
    let deal: Transaction[] = [];
    const flush = () => {
      if (!deal.length) return;
      const newest = deal.reduce((m, r) => (isoDate(r.date) > m ? isoDate(r.date) : m), "");
      out.set(`${newest}|${teams}`, deal);
      deal = [];
    };
    for (const r of sorted) {
      const prev = deal.length ? isoDate(deal[deal.length - 1]!.date) : null;
      if (prev && daysBetween(prev, isoDate(r.date)) > MAX_GAP_DAYS) flush();
      deal.push(r);
    }
    flush();
  }
  return out;
}

/** How many cards a candidate window would yield, without building them. */
function countMoves(window: string[]): number {
  const rows = TRANSACTIONS.filter((t) => window.includes(isoDate(t.date)) && significant(t));
  const signings = new Set(rows.filter((r) => r.type !== "Trade").map((r) => normName(r.player)));
  const rulings = LEAGUE_RULINGS.filter((r) => window.includes(r.date)).length;
  return tradeGroups(rows).size + signings.size + rulings;
}

function attempt<T>(fn: () => T | null, what: string): T | null {
  try {
    return fn();
  } catch (err) {
    console.error(`[newsDay] skipped ${what}:`, err);
    return null;
  }
}

/** What the strip needs, without shipping the rulings twice. */
export function newsSummary(): {
  id: string;
  headline: string;
  dateLabel: string;
  teams: string[];
  more: number;
} | null {
  const day = latestNewsDay();
  if (!day) return null;
  const lead = day.moves[0]!;
  return {
    id: `${day.date}:${day.moves.length}`,
    headline: lead.headline,
    dateLabel: lead.dateLabel,
    teams: lead.teams,
    more: day.moves.length - 1,
  };
}

const swing = (m: NewsMove) =>
  Math.max(0, ...m.winShifts.map((w) => Math.abs(w.afterWins - w.beforeWins)));
