"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  validateTrade,
  validateSigning,
  validateSignAndTrade,
  veteranExtensionMax,
  extensionRoutes,
  seasonFrom,
  violatesStepien,
  maxIncomingSalary,
  spendingPower,
  classifyTier,
  type Contract,
  type Trade,
  type TeamTradeSummary,
  type MechanismId,
  outgoingTradeSalary,
} from "@apron/cba-engine";
import { C, TEAM_IDS, teamMeta, teamNickname, signableFrom, byNickname, currentSalary, deadMoneyOf, deemedMinSalary, experienceOf, assetMeterValue, pickValue, pickSwapValue, isExtensionEligible, computeWaive, isOption, isOpenOn, feedStateOf, exceptionClock, isRowDSigning, CALENDAR, tpeLedger, judgeWithExceptions, EXCEPTION_LABEL, type ExceptionPlan, stepienFindingFor, hardCapDetailFor, positionOf, impactScoreOf, ageOf, teamProjection, type FreeAgent, type Move, hardCapLine, hardCapOrdinal } from "@/lib/league";
import { eggReady, heatCultureEgg, lightTheBeam, moveTouches, strikeEgg, introEgg, rockCrackEgg, subwayEgg, chalkTossEgg, hawkDiveEgg, cigarEgg, swarmEgg, stampedeEgg, summitEgg, assemblyLineEgg, lightYearsEgg, launchEgg, brickyardEgg, theWallEgg, premiereEgg, gritGrindEgg, whiteHotEgg, antlersEgg, northernLightsEgg, beadThrowEgg, bingBongEgg, finaleEgg, bellTollEgg, valleySunriseEgg, dameTimeEgg, theNorthEgg, theRiffEgg, blossomsEgg, perfectionEgg, lotteryEgg, freezeEgg, auditEgg, commissionerEgg, heistEgg, complianceEgg, forfeitEgg, caseFileEgg, fourBouncesEgg, hornEgg, taffyEgg } from "@/components/teamEggs";
import { forfeituresOf, rulingDateLabel } from "@apron/data";
import { monitoringOn } from "@/lib/teamPage";
import { suggestSignings, faImpact, SIGN_POSITIONS } from "@/lib/signingFit";
import { signingBars } from "@/lib/released";
import { REPORTED_BUYOUTS, REPORTED_BUYOUTS_NOTE } from "@/lib/buyout";
import { ReleasedDrawer } from "@/components/ReleasedDrawer";
import { ImpactPill, PosBadge } from "@/components/PlayerTags";
import { Term } from "@/components/Term";
import { findTradePackages, findOffersForPlayer, type TradePackage } from "@/lib/tradeFinder";
import { track } from "@/lib/analytics";
import { explainBlocked } from "@/lib/tradeFix";
import { blockTexts, stepienBlock, EXTRA_BLOCK_PROVISION, type ExtraBlock } from "@/lib/verdict";
import { useLeague, dispatchMove, toggleRenounce, decodeMovesParam, useSessionSource, restoreOwnSession } from "@/lib/store";
import { BOARD_KEY } from "@/lib/storageKeys";
import { provision, provisionForCheck, type Provision } from "@/lib/provisions";
import { leagueData, mechanismReach, isoPlusDays, isoPlusMonths, SIM_DATE, TRADE_DEADLINE, tradeTiming, YEAR, IN_SEASON, ROSTER_LIMIT, rosterLimitOn, boardFirstYear, SEASON_LENGTH } from "@/lib/league";
import { arrivalSalary, tradeBonusThisSeason, tradeableOn, shortDate, matchableIncoming } from "@apron/cba-engine";
import { homeHeadline } from "@/lib/phase";

const headline = homeHeadline();
import { fmtM, fmtFull } from "@/lib/format";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Thermometer } from "@/components/Thermometer";
import { leagueToast } from "@/components/SiteEggs";
import { TeamPicker } from "@/components/TeamPicker";
import { ShareCardModal } from "@/components/ShareCardModal";
import { OffseasonRecapModal } from "@/components/OffseasonRecapModal";
import { decodeTradeParam, pickShareLabel, tradeDateOf, type DecodedPick, type TradeDay } from "@/lib/trade-share";
import { shortPlayerName } from "@/lib/names";
import { TradeTray, useTrayVisible, type TrayHaul } from "@/components/TradeTray";
import { TradeDocket, buildDocket, piecesText, buildChecks, DocketWhy, MoveTriggers, tradeConsequences } from "@/components/TradeDocket";
import { TierBadge } from "@/components/TierBadge";
import { TeamLogo } from "@/components/TeamLogo";

interface Sel {
  from: string;
  to: string;
}
/** Teams the board holds at once. */
const MAX_BOARD = 8;
/** A sign-and-trade staged onto the board: the re-sign terms + the facts the
 * execute step needs (rights, prior salary, BYC, the sender's ceiling). */
interface StStage {
  playerId: string;
  playerName: string;
  fromTeam: string;
  salary: number;
  years: number;
  birdStatus?: "bird" | "early_bird" | "non_bird";
  priorSalary: number;
  hold: number;
  byc: boolean;
  ceiling: number;
}
/** The one surface that can be open over the board. Each kind carries what
 * its surface needs and nothing else; `null` is the bare board. */
type Overlay =
  | { kind: "shortcuts" }
  | { kind: "share" }
  | { kind: "finder" }
  | { kind: "recap"; moves: Move[]; teams: string[] }
  | { kind: "sign"; team: string; faId?: string; st?: boolean }
  | { kind: "extend"; team: string; playerId: string; playerName: string }
  | { kind: "waive"; team: string; playerId: string; playerName: string }
  | { kind: "released"; playerId: string };
/** Surfaces that listen for Escape themselves and call their own onClose. */
const SELF_CLOSING: ReadonlySet<Overlay["kind"]> = new Set(["share", "recap"]);

interface PickSwap {
  year: number;
  round: 1 | 2;
  favoredTo: string;
  otherTeam: string;
}
const swapKey = (s: PickSwap) => `${s.year}|${s.round}|${s.favoredTo}|${s.otherTeam}`;
type LG = ReturnType<typeof useLeague>;

// Picks come from the session pick-ownership ledger (lg.picksOf) — executed
// trades actually transfer them.

function mechColor(id: MechanismId | null): string {
  if (id === "bird" || id === "cap_room") return "var(--tier-below_cap)";
  if (id === "minimum") return "var(--tier-over_cap)";
  if (id === null) return "var(--muted)";
  return "var(--tier-taxpayer)";
}

const BIRD_LABEL: Record<string, string> = {
  bird: "BIRD",
  early_bird: "EARLY BIRD",
  non_bird: "NON-BIRD",
};

const MECH_SHORT: Record<MechanismId, string> = {
  bird: "Bird",
  cap_room: "Cap space",
  ntmle: "NT-MLE",
  tpmle: "Tax MLE",
  room_mle: "Room MLE",
  bae: "BAE",
  minimum: "Min",
};

export default function OffseasonSim() {
  const lg = useLeague();
  const session = useSessionSource();
  const [board, setBoard] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  // The one surface open over the board, or none. This was seven independent
  // pieces of state (two booleans, a third boolean, four nullable objects),
  // which made "two drawers at once" a state the board could be in: Escape
  // never closed the waive drawer, T and S opened a second surface behind it,
  // and one Escape closed the recap and the finder together. One value, one
  // surface; opening another replaces it.
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const closeOverlay = () => setOverlay(null);
  const shareOpen = overlay?.kind === "share";
  const shortcutsOpen = overlay?.kind === "shortcuts";
  const finderOpen = overlay?.kind === "finder";
  // A shared offseason (?gm=) greets the visitor with a recap of every move
  // it staged; closing it drops them onto the live board with those moves.
  const recap = overlay?.kind === "recap" ? overlay : null;
  const signFor = overlay?.kind === "sign" ? overlay : null;
  const extendFor = overlay?.kind === "extend" ? overlay : null;
  const waiveFor = overlay?.kind === "waive" ? overlay : null;
  // Undone or signed behind the open list, he isn't a free agent any more.
  const releasedFor = overlay?.kind === "released" ? lg.freeAgents().find((f) => f.playerId === overlay.playerId) ?? null : null;
  // The day trades are judged on: today, or the deadline with every freeze
  // that lifts by then lifted (Art. VII §8(d), §8(f), §6(j)(4)).
  const [tradeDay, setTradeDay] = useState<TradeDay>("today");
  const tradeDate = tradeDateOf(tradeDay);
  const { lockedNow, lockedAtDeadline } = useMemo(() => {
    const act = lg.contracts.filter((c) => !c.deadMoney && !c.twoWay && c.restriction);
    return {
      lockedNow: act.filter((c) => !tradeableOn(c, SIM_DATE)).length,
      lockedAtDeadline: act.filter((c) => !tradeableOn(c, TRADE_DEADLINE)).length,
    };
  }, [lg.contracts]);
  const router = useRouter();
  const [sel, setSel] = useState<Record<string, Sel>>({});
  const [pickSel, setPickSel] = useState<Record<string, Sel>>({});
  // User-created pick swaps: favoredTo takes the more favorable of the two
  // teams' same-year/round firsts. A right, not a concrete transfer.
  const [swapSel, setSwapSel] = useState<PickSwap[]>([]);
  // A STAGED sign-and-trade: the free agent re-signs on his old team's ledger
  // at the chosen rate (a temp contract every surface can see), and the deal
  // itself is built on the board like any trade. Executing dispatches the
  // real sign_trade move with all the legs.
  const [stStage, setStStage] = useState<StStage | null>(null);

  // Stage a found trade package onto the board (adds both teams + selects moves).
  const loadTradePackage = (acquirer: string, seller: string, targetId: string, playerIds: string[], sweetenerIds: string[] = []) => {
    setBoard((b) => {
      const next = [...b];
      for (const t of [acquirer, seller]) if (!next.includes(t) && next.length < MAX_BOARD) next.push(t);
      return next;
    });
    setSel(() => {
      const s: Record<string, Sel> = { [targetId]: { from: seller, to: acquirer } };
      for (const pid of sweetenerIds) s[pid] = { from: seller, to: acquirer };
      for (const pid of playerIds) s[pid] = { from: acquirer, to: seller };
      return s;
    });
    closeOverlay();
  };

  // Persist the board across reloads and restore a shared ?board= list.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      // A shared trade link (?t=) lands HERE, on the full offseason page:
      // stage the deal, open the card, and closing it leaves the visitor on
      // the real board — teams, rosters, signings and all.
      const t = params.get("t");
      if (t) {
        const d = decodeTradeParam(t);
        if (d && (d.players.length || d.picks.length || d.swaps.length)) {
          const saved = JSON.parse(localStorage.getItem(BOARD_KEY) || "[]");
          const merged = [...d.teams, ...(Array.isArray(saved) ? saved : [])]
            .filter((id: string, i: number, arr: string[]) => TEAM_IDS.includes(id) && arr.indexOf(id) === i)
            .slice(0, 8);
          setBoard(merged);
          setSel(Object.fromEntries(d.players.map((m) => [m.playerId, { from: m.from, to: m.to }])));
          setPickSel(Object.fromEntries(d.picks.map((m) => [m.id, { from: m.from, to: m.to }])));
          setSwapSel(
            d.swaps.map((s) => ({ year: s.year, round: s.round as 1 | 2, favoredTo: s.favoredTo, otherTeam: s.otherTeam })),
          );
          setTradeDay(d.day);
          setOverlay({ kind: "share" });
          track("trade_link_open");
          setReady(true);
          return;
        }
      }
      // A shared offseason (?gm=) stages a whole session of moves (the store
      // hydrates them from the same param). Greet the visitor with a recap of
      // what they opened; the board is restored from &board= just below.
      const gm = params.get("gm");
      if (gm) {
        const shared = decodeMovesParam(gm);
        if (shared) {
          const boardTeams = (params.get("board") || "")
            .split(",")
            .filter((id) => TEAM_IDS.includes(id));
          setOverlay({ kind: "recap", moves: shared, teams: boardTeams });
        }
      }
      // Deep links from team pages / SEO landing pages: ?team=<ID> opens the
      // board focused on that team, ?sign=<ID> also pops its signing drawer.
      // A deep link REPLACES whatever was autoselected/restored — you asked to
      // start a move about THIS team, so the board becomes just this team.
      const focus = (params.get("sign") || params.get("team") || "").toUpperCase();
      const wantSign = !!params.get("sign");
      const param = params.get("board");
      const raw = param
        ? param.split(",")
        : JSON.parse(localStorage.getItem(BOARD_KEY) || "null");
      const start =
        focus && TEAM_IDS.includes(focus)
          ? [focus]
          : Array.isArray(raw)
            ? raw.filter((t2: string) => TEAM_IDS.includes(t2)).slice(0, 8)
            : [];
      if (start.length) setBoard(start);
      if (wantSign && TEAM_IDS.includes(focus)) setOverlay({ kind: "sign", team: focus });
      if (focus && TEAM_IDS.includes(focus)) {
        track(wantSign ? "deeplink_sign" : "deeplink_trade");
        // Tidy the address bar so a refresh doesn't re-trigger the deep link.
        window.history.replaceState(null, "", window.location.pathname);
      }
    } catch {
      /* ignore */
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(BOARD_KEY, JSON.stringify(board));
    } catch {
      /* ignore */
    }
  }, [board, ready]);

  // Restoring a saved session (localStorage / a shared link) replays the
  // whole move list through the store shortly after mount — the eggs must
  // never mistake that for a fresh move, or every reload re-fires the last
  // move's effect. Anything inside the boot window, or arriving as a
  // multi-move jump, is hydration.
  const eggBoot = useRef(Date.now());
  const freshMove = (prev: number | null, n: number) =>
    prev !== null && n === prev + 1 && Date.now() - eggBoot.current > 2500;

  // A team ARRIVING on the board gets a one-time logo flourish on its new
  // card — the mobile-friendly replacement for ambient autoplay (a restored
  // session inside the boot window stays quiet; scenes play on arrival).
  const prevBoard = useRef<string[] | null>(null);
  const [flourishTeam, setFlourishTeam] = useState<string | null>(null);
  useEffect(() => {
    const prev = prevBoard.current;
    prevBoard.current = board;
    if (!prev || Date.now() - eggBoot.current < 2500) return;
    const added = board.find((t) => !prev.includes(t));
    if (added) setFlourishTeam(added);
  }, [board]);

  // SAC easter egg: any move of yours that IMPROVES the Kings' projection
  // lights the beam off their board card. The baseline resets whenever SAC
  // joins the board, so only real gains fire it — undo never does.
  const sacOnBoard = board.includes("SAC");
  const sacProj = useRef<{ n: number; wins: number; nrtg: number } | null>(null);
  useEffect(() => {
    if (!sacOnBoard) {
      sacProj.current = null;
      return;
    }
    const p = teamProjection("SAC", lg.contracts);
    if (!p) return;
    const prev = sacProj.current;
    sacProj.current = { n: lg.moves.length, wins: p.projWins, nrtg: p.projNrtg };
    const last = lg.moves[lg.moves.length - 1];
    if (!prev || !freshMove(prev.n, lg.moves.length) || !last || !moveTouches(last, "SAC")) return;
    // A full projected win always beams; short of that, a clear net-rating
    // gain does too (small wins-conserving moves can round to +0).
    if (p.projWins > prev.wins || p.projNrtg > prev.nrtg + 0.1) lightTheBeam();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lg.moves.length, sacOnBoard]);

  // Board showpieces: every team the move set off reacts — each egg self-
  // queues (teamEggs.ts) so co-fires play in sequence, and the cooldown
  // policy keeps a repeated trigger from replaying the same show. League-
  // scale jackpots are mutually exclusive (one takeover per move, rarest
  // first); team reactions fire independently alongside them. Projection and
  // apron-tier baselines are snapshotted on EVERY run so hydration and undo
  // update them silently — only a single fresh move may fire from them.
  const prevMoveCount = useRef<number | null>(null);
  const projPrev = useRef<Record<string, { wins: number; nrtg: number; delta: number }>>({});
  const tierPrev = useRef<Record<string, string>>({});
  const contractsPrev = useRef<Contract[] | null>(null);
  useEffect(() => {
    const n = lg.moves.length;
    const prev = prevMoveCount.current;
    prevMoveCount.current = n;
    const before = contractsPrev.current;
    contractsPrev.current = lg.contracts;
    // Projection baselines for EVERY board team — improvement eggs, Denver's
    // paydirt (#1 overall), and the league jackpots (82-0 / 0 wins) read here.
    const gains: Record<string, { wins: number; nrtg: number; crossed10: boolean; projWins: number; prevWins: number }> = {};
    for (const t of Object.keys(projPrev.current)) if (!board.includes(t)) delete projPrev.current[t];
    for (const t of board) {
      const p = teamProjection(t, lg.contracts);
      if (!p) continue;
      const old = projPrev.current[t];
      projPrev.current[t] = { wins: p.projWins, nrtg: p.projNrtg, delta: p.deltaWins };
      if (old)
        gains[t] = {
          wins: p.projWins - old.wins,
          nrtg: p.projNrtg - old.nrtg,
          crossed10: old.delta < 10 && p.deltaWins >= 10,
          projWins: p.projWins,
          prevWins: old.wins,
        };
    }
    // Apron-tier crossings, both directions: MIN ducking under (aurora),
    // anyone crossing UP into the second apron (the freeze).
    let minDucked = false;
    let frozeOver: string | null = null;
    for (const t of Object.keys(tierPrev.current)) if (!board.includes(t)) delete tierPrev.current[t];
    for (const t of board) {
      const tier = lg.capSheet(t).tier;
      const old = tierPrev.current[t];
      tierPrev.current[t] = tier;
      if (t === "MIN" && old === "second_apron" && tier !== "second_apron") minDucked = true;
      if (old && old !== "second_apron" && tier === "second_apron" && frozeOver === null) frozeOver = t;
    }
    if (!freshMove(prev, n)) return;
    const mv = lg.moves[n - 1]!;
    const impactOf = (pid: string) => {
      const c = lg.contracts.find((x) => x.playerId === pid);
      return c ? impactScoreOf(c) : 0;
    };
    // who just received a star? (CHI intro / LAL premiere share this shape)
    const arrival = (team: string, minImpact: number, minSalary = 0) => {
      if (mv.kind === "trade")
        return mv.players.find(
          (p) => p.to === team && impactOf(p.playerId) >= minImpact && salaryOf(p.playerId) >= minSalary,
        )?.playerId;
      if (minSalary > 0) return undefined; // the premiere is trade-only, per the lore
      if (mv.kind === "sign" && mv.teamId === team && impactOf(mv.playerId) >= minImpact) return mv.playerId;
      if (mv.kind === "sign_trade" && mv.toTeam === team && impactOf(mv.playerId) >= minImpact) return mv.playerId;
      return undefined;
    };
    const touches = (t: string) => board.includes(t) && moveTouches(mv, t);
    const chiStar = board.includes("CHI") ? arrival("CHI", 60) : undefined;
    const lalMax = board.includes("LAL") ? arrival("LAL", 0, 0.28 * C.salaryCap) : undefined;
    const miaMins = lg.moves.filter((m) => m.kind === "sign" && m.teamId === "MIA" && m.mechanism === "minimum").length;
    // The chalk toss is HIS pregame ritual — it fires only if Cleveland
    // brings LeBron James himself home, by any route.
    const LEBRON = "jamesle01";
    const cleLeBron =
      board.includes("CLE") &&
      ((mv.kind === "trade" && mv.players.some((p) => p.playerId === LEBRON && p.to === "CLE")) ||
        (mv.kind === "sign" && mv.teamId === "CLE" && mv.playerId === LEBRON) ||
        (mv.kind === "sign_trade" && mv.toTeam === "CLE" && mv.playerId === LEBRON));
    // ---- ported tranche-4/5 detections ----
    const wasTeamOf = (pid: string) => before?.find((c) => c.playerId === pid)?.teamId;
    const gainOf = (t: string) => !!gains[t] && (gains[t]!.wins > 0 || gains[t]!.nrtg > 0.1);
    // league jackpots
    const perfectTeam = board.find((t) => gains[t] && gains[t]!.projWins >= 82 && touches(t));
    const lotteryTeam = board.find((t) => gains[t] && gains[t]!.projWins <= 8 && touches(t));
    // An extension or a waive names no team, and moveTouches answers "yes"
    // for every team so the projection can decide. Counted here, one waive
    // was all thirty franchises and summoned the Commissioner on move one.
    const namesTeams = (m: Move) => m.kind !== "extend" && m.kind !== "waive";
    const touchedAll = TEAM_IDS.every((t) => lg.moves.some((m) => namesTeams(m) && moveTouches(m, t)));
    const spendOf = (m: Move) => (m.kind === "sign" || m.kind === "sign_trade" || m.kind === "extend" ? m.salary * (m.years ?? 1) : 0);
    const spentNow = lg.moves.reduce((s2, m) => s2 + spendOf(m), 0);
    // team pieces
    const dalOut = mv.kind === "trade" ? mv.players.filter((p) => wasTeamOf(p.playerId) === "DAL" && p.to !== "DAL").length : 0;
    const chaAssets =
      mv.kind === "trade" ? mv.players.filter((p) => p.to === "CHA").length + (mv.picks ?? []).filter((p) => p.to === "CHA").length : 0;
    const memIn = mv.kind === "trade" ? mv.players.filter((p) => p.to === "MEM").reduce((s2, p) => s2 + salaryOf(p.playerId), 0) : 0;
    const memOut =
      mv.kind === "trade"
        ? mv.players.filter((p) => wasTeamOf(p.playerId) === "MEM" && p.to !== "MEM").reduce((s2, p) => s2 + salaryOf(p.playerId), 0)
        : 0;
    const pickVal = (id: string) => {
      const [o, y, r2] = id.split("|");
      return pickValue(Number(y), r2 === "1" ? 1 : 2, o!);
    };
    const meterOf = (pid: string) => {
      const c = lg.contracts.find((x) => x.playerId === pid);
      return c ? assetMeterValue(c) : 0;
    };
    const indIn =
      mv.kind === "trade"
        ? mv.players.filter((p) => p.to === "IND").reduce((s2, p) => s2 + meterOf(p.playerId), 0) +
          (mv.picks ?? []).filter((p) => p.to === "IND").reduce((s2, p) => s2 + pickVal(p.id), 0)
        : 0;
    const indOut =
      mv.kind === "trade"
        ? mv.players.filter((p) => wasTeamOf(p.playerId) === "IND" && p.to !== "IND").reduce((s2, p) => s2 + meterOf(p.playerId), 0) +
          (mv.picks ?? []).filter((p) => p.from === "IND" && p.to !== "IND").reduce((s2, p) => s2 + pickVal(p.id), 0)
        : 0;
    const torExpiring =
      mv.kind === "trade" &&
      mv.players.some((p) => {
        if (p.to !== "TOR") return false;
        const c = lg.contracts.find((x) => x.playerId === p.playerId);
        return !!c && c.years.filter((y) => y.leagueYear >= YEAR && y.salary > 0).length === 1;
      });
    const utaPicksOf = (m: Move) => (m.kind === "trade" ? (m.picks ?? []).filter((p) => p.to === "UTA").length : 0);
    const utaPicksNow = lg.moves.reduce((s2, m) => s2 + utaPicksOf(m), 0);
    const utaPicksThis = utaPicksOf(mv);
    const denFirst =
      !!gains.DEN &&
      gains.DEN.wins > 0 &&
      touches("DEN") &&
      TEAM_IDS.every((t) => t === "DEN" || (teamProjection(t, lg.contracts)?.projWins ?? 0) < (gains.DEN?.projWins ?? 0));
    const porStar = board.includes("POR") ? arrival("POR", 75) : undefined;
    const porMidnight = new Date().getHours() === 0 && touches("POR");
    // THE HEIST: a trade where one side robs the other on the value meter
    let heistWinner: string | undefined;
    if (mv.kind === "trade") {
      const teamsIn = new Set<string>();
      mv.players.forEach((p) => { teamsIn.add(p.to); const f = wasTeamOf(p.playerId); if (f) teamsIn.add(f); });
      (mv.picks ?? []).forEach((p) => { teamsIn.add(p.to); if (p.from) teamsIn.add(p.from); });
      let bestNet = -Infinity, bestRecv = 0, bestGiven = 0;
      teamsIn.forEach((t) => {
        const recv =
          mv.players.filter((p) => p.to === t).reduce((a, p) => a + meterOf(p.playerId), 0) +
          (mv.picks ?? []).filter((p) => p.to === t).reduce((a, p) => a + pickVal(p.id), 0);
        const given =
          mv.players.filter((p) => wasTeamOf(p.playerId) === t && p.to !== t).reduce((a, p) => a + meterOf(p.playerId), 0) +
          (mv.picks ?? []).filter((p) => p.from === t && p.to !== t).reduce((a, p) => a + pickVal(p.id), 0);
        if (recv - given > bestNet) { bestNet = recv - given; bestRecv = recv; bestGiven = given; heistWinner = t; }
      });
      if (!(heistWinner && bestNet >= 25 && bestRecv >= bestGiven * 2 && board.includes(heistWinner))) heistWinner = undefined;
    }
    // ---- the ruling, the reunion, the horn ----
    // The Clippers' monitoring program: its ruling, and which of its years
    // the board's day falls in. Nothing fires once the program has run out.
    const lacMonitor = monitoringOn("LAC", SIM_DATE);
    const lacSigned =
      lacMonitor && board.includes("LAC")
        ? mv.kind === "sign" && mv.teamId === "LAC"
          ? mv.playerId
          : mv.kind === "sign_trade" && mv.toTeam === "LAC"
            ? mv.playerId
            : undefined
        : undefined;
    const lacForfeited = forfeituresOf("LAC").filter((f) => f.round === 1).map((f) => f.year).sort();
    const lacFirstOut =
      mv.kind === "trade" && board.includes("LAC") && lacForfeited.length > 0
        ? (mv.picks ?? []).find((p) => p.from === "LAC" && p.to !== "LAC" && p.id.endsWith("|1"))
        : undefined;
    const KAWHI = "leonaka01";
    const kawhiHome = mv.kind === "trade" && !!lacMonitor && mv.players.some((p) => p.playerId === KAWHI && p.to === "LAC");
    const kawhiInToronto = lg.contracts.some((c) => c.playerId === KAWHI && c.teamId === "TOR" && !c.deadMoney);
    const stretched = mv.kind === "waive" && mv.stretch ? before?.find((c) => c.playerId === mv.playerId && !c.deadMoney) : undefined;

    // League jackpots — one takeover per move, rarest first, and each rung
    // checks its cooldown so a spent show doesn't swallow the move for the
    // rungs below it. Perfection/Lottery/Commissioner/Audit fire from the
    // STATE (not a crossing): a session restored already at 82-0 still gets
    // its show, and the once-per-session policy is what stops repeats.
    if (perfectTeam && eggReady("perfection")) perfectionEgg(teamMeta(perfectTeam).name);
    else if (lotteryTeam && eggReady("lottery")) lotteryEgg(lotteryTeam);
    else if (kawhiHome && eggReady("casefile")) caseFileEgg(rulingDateLabel(lacMonitor!.since));
    else if (touchedAll && eggReady("commish")) commissionerEgg();
    else if (frozeOver && touches(frozeOver) && eggReady(`freeze:${frozeOver}`)) freezeEgg(frozeOver);
    else if (spentNow >= 1_000_000_000 && eggReady("audit")) auditEgg(`${spentNow.toLocaleString("en-US")}`);
    else if (heistWinner && eggReady("heist")) heistEgg(teamMeta(heistWinner).name);
    else if (mv.kind === "trade" && mv.day === "deadline" && eggReady("horn"))
      hornEgg(shortDate(TRADE_DEADLINE).replace(/, \d{4}$/, ""));

    // Team reactions — independent checks (not else-if): a multi-team deal
    // can trip several, and the queue serializes them. Ordered by billing.
    if (chiStar) introEgg(lg.playerName(chiStar));
    if (cleLeBron) chalkTossEgg("LeBron James");
    if (lalMax && mv.kind === "trade") premiereEgg();
    if (
      board.includes("OKC") &&
      mv.kind === "trade" &&
      (mv.picks ?? []).some((p) => p.to === "OKC" && p.id.endsWith("|1"))
    ) {
      strikeEgg(lg.picksOf("OKC").filter((p) => p.round === 1).length);
    }
    if (board.includes("SAS") && moveTouches(mv, "SAS") && lg.moves.filter((m) => moveTouches(m, "SAS")).length === 5) {
      rockCrackEgg();
    }
    if (
      board.includes("BKN") &&
      mv.kind === "trade" &&
      (mv.players.some((p) => p.to === "BKN") ||
        (mv.picks ?? []).some((p) => p.to === "BKN" || p.from === "BKN") ||
        (mv.pickSwaps ?? []).some((s) => s.favoredTo === "BKN" || s.otherTeam === "BKN"))
    ) {
      subwayEgg();
    }
    if (mv.kind === "extend" && board.includes("MIL") && lg.contracts.find((c) => c.playerId === mv.playerId)?.teamId === "MIL")
      antlersEgg(mv.playerName);
    if (minDucked && touches("MIN")) northernLightsEgg();
    if (mv.kind === "sign" && mv.teamId === "MIA" && mv.mechanism === "minimum" && miaMins === 2 && board.includes("MIA")) whiteHotEgg();
    if (mv.kind === "sign" && mv.teamId === "DET" && board.includes("DET") && gainOf("DET")) assemblyLineEgg();
    if (gains.GSW?.crossed10 && touches("GSW")) lightYearsEgg();
    if ((gains.BOS?.wins ?? 0) >= 3 && touches("BOS")) cigarEgg();
    if ((gains.NYK?.wins ?? 0) >= 1 && touches("NYK")) bingBongEgg();
    if (mv.kind === "trade" && gainOf("NOP") && touches("NOP")) beadThrowEgg();
    if (gainOf("WAS") && touches("WAS")) blossomsEgg();
    if (porStar || porMidnight) dameTimeEgg();
    if (denFirst) summitEgg();
    if (torExpiring && board.includes("TOR")) theNorthEgg();
    if (chaAssets >= 3 && board.includes("CHA")) swarmEgg();
    if (dalOut >= 3 && board.includes("DAL")) stampedeEgg();
    if (mv.kind === "trade" && board.includes("MEM") && memIn > 0 && memIn > memOut) gritGrindEgg();
    if (mv.kind === "trade" && board.includes("IND") && indOut > 0 && indIn >= indOut + 5) brickyardEgg();
    if (utaPicksThis > 0 && utaPicksNow >= 3 && utaPicksNow - utaPicksThis < 3 && board.includes("UTA")) theRiffEgg();
    if ((gains.HOU?.wins ?? 0) >= 2 && touches("HOU")) launchEgg();
    if ((gains.PHI?.wins ?? 0) >= 2 && touches("PHI")) bellTollEgg();
    if (gainOf("ATL") && touches("ATL")) hawkDiveEgg();
    if ((gains.LAC?.wins ?? 0) >= 2 && touches("LAC")) theWallEgg();
    if ((gains.ORL?.wins ?? 0) >= 2 && touches("ORL")) finaleEgg();
    if (gainOf("PHX") && touches("PHX")) valleySunriseEgg();
    if (lacSigned) complianceEgg(lg.playerName(lacSigned), lacMonitor!.year, lacMonitor!.of);
    if (lacFirstOut) forfeitEgg(lacForfeited, Number(lacFirstOut.id.split("|")[1]), lacFirstOut.to);
    if (kawhiInToronto && (gains.TOR?.wins ?? 0) >= 1 && touches("TOR")) fourBouncesEgg();
    // Art. VII §7(d)(6): twice the seasons left, plus one. The count is the
    // one the waive itself was booked with.
    const taffy = stretched && board.includes(stretched.teamId) ? computeWaive(stretched).stretch : null;
    if (stretched && taffy) taffyEgg(stretched.teamId, stretched.playerName, taffy.years);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lg.moves.length]);

  // Power-user keys: T finder · S sign · G glossary · ? this card.
  // Escape closes the open surface from anywhere (including inputs);
  // open-a-surface keys go inert while one is up.
  const overlayKind = overlay?.kind ?? null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") {
        // The share card and the recap listen for Escape themselves and call
        // their onClose; closing them here too would be the same close twice.
        if (overlayKind && !SELF_CLOSING.has(overlayKind)) setOverlay(null);
        return;
      }
      if (e.key === "?" && overlayKind === "shortcuts") {
        setOverlay(null);
        return;
      }
      const el = e.target as HTMLElement | null;
      if (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;
      if (overlayKind) return;
      const k = e.key.toLowerCase();
      if (e.key === "?") setOverlay({ kind: "shortcuts" });
      else if (k === "t") setOverlay({ kind: "finder" });
      else if (k === "g") router.push("/glossary");
      else if (k === "s" && board.length) setOverlay({ kind: "sign", team: board[0]! });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, board, overlayKind]);

  // Header wordmark on the home page → back to the team picker.
  useEffect(() => {
    const toPicker = () => {
      setBoard([]);
      setSel({});
      setPickSel({});
      setSwapSel([]);
    };
    window.addEventListener("ota:pick-team", toPicker);
    return () => window.removeEventListener("ota:pick-team", toPicker);
  }, []);

  const addTeam = (id: string) =>
    setBoard((b) => (b.includes(id) || b.length >= MAX_BOARD ? b : [...b, id]));
  const removeTeam = (id: string) => {
    setBoard((b) => b.filter((t) => t !== id));
    setSel((s) => {
      const n = { ...s };
      for (const [p, mv] of Object.entries(n)) if (mv.from === id || mv.to === id) delete n[p];
      return n;
    });
    setPickSel((s) => {
      const n = { ...s };
      for (const [p, mv] of Object.entries(n)) if (mv.from === id || mv.to === id) delete n[p];
      return n;
    });
    setSwapSel((sw) => sw.filter((s) => s.favoredTo !== id && s.otherTeam !== id));
    // A drawer open on the team that just left has nothing to act on. (Only
    // the sign drawer used to close; extend and waive stayed up over a team
    // no longer on the board.) A staged sign-and-trade from it goes too.
    setOverlay((o) => (o && "team" in o && o.team === id ? null : o));
    setStStage((st) => (st?.fromTeam === id ? null : st));
  };
  const togglePlayer = (pid: string, from: string) =>
    setSel((s) => {
      const n = { ...s };
      if (n[pid]) delete n[pid];
      else n[pid] = { from, to: board.find((t) => t !== from) ?? from };
      return n;
    });
  const setDest = (pid: string, to: string) =>
    setSel((s) => ({ ...s, [pid]: { ...s[pid]!, to } }));
  const setPickDest = (pid: string, to: string) =>
    setPickSel((s) => ({ ...s, [pid]: { ...s[pid]!, to } }));
  const togglePick = (pid: string, from: string) =>
    setPickSel((s) => {
      const n = { ...s };
      if (n[pid]) delete n[pid];
      else n[pid] = { from, to: board.find((t) => t !== from) ?? from };
      return n;
    });
  const addSwap = (s: PickSwap) =>
    setSwapSel((sw) => (sw.some((x) => swapKey(x) === swapKey(s)) ? sw : [...sw, s]));
  const removeSwap = (key: string) =>
    setSwapSel((sw) => sw.filter((s) => swapKey(s) !== key));

  // The staged S&T player's TEMP contract, sitting on his old team's books
  // exactly the way the executed move would write it (raises by rights, BYC
  // tag when it applies) — so validateTrade prices him correctly for free.
  const stContract = useMemo(() => {
    if (!stStage) return null;
    const n = Math.max(3, Math.min(stStage.years, 4));
    const start = Number(YEAR.slice(0, 4));
    const raise = stStage.birdStatus === "non_bird" ? 0.05 : 0.08;
    const yrs = Array.from({ length: n }, (_, k) => ({
      leagueYear: `${start + k}-${String((start + 1 + k) % 100).padStart(2, "0")}`,
      salary: Math.round(stStage.salary * (1 + raise * k)),
      guarantee: "full" as const,
    }));
    const existing = lg.contracts.find((c) => c.playerId === stStage.playerId);
    return {
      playerId: stStage.playerId,
      playerName: stStage.playerName,
      teamId: stStage.fromTeam,
      years: [...(existing?.years.filter((y) => y.leagueYear < YEAR) ?? []), ...yrs],
      bycPriorSalary: stStage.byc ? stStage.priorSalary : undefined,
      signedUsing: "Sign-and-trade",
    } as Contract;
  }, [stStage, lg.contracts]);
  const boardContracts = useMemo(
    () =>
      stContract
        ? [...lg.contracts.filter((c) => c.playerId !== stContract.playerId), stContract]
        : lg.contracts,
    [lg.contracts, stContract],
  );
  const boardData = useMemo(
    () => (stContract ? leagueData(boardContracts, lg.moves) : lg.data),
    [boardContracts, stContract, lg.data, lg.moves],
  );

  const { trade, verdict, byTeam } = useMemo(() => {
    const players = Object.entries(sel)
      .filter(([, mv]) => board.includes(mv.from) && board.includes(mv.to))
      .map(([pid, mv]) => ({ playerId: pid, from: mv.from, to: mv.to }));
    // Kept holds consume below-cap absorption room (not apron status). A
    // staged S&T converts HIS hold into the temp salary, so it drops out.
    const capHolds = Object.fromEntries(
      board.map((t) => [t, Math.max(0, lg.teamHolds(t) - (stStage?.fromTeam === t ? stStage.hold : 0))]),
    );
    // If matching fails, a standing TPE (largest exception, whole players) or
    // a signing exception that can take a contract by assignment absorbs the
    // incoming players, and that is what gets judged.
    const { trade: tr, verdict: v } = judgeWithExceptions(
      boardData,
      { teams: board, players, capHolds, date: tradeDate, timing: tradeTiming(tradeDate) },
      lg.moves,
    );
    return { trade: tr, verdict: v, byTeam: new Map(v.teams.map((t) => [t.teamId, t])) };
  }, [board, sel, lg, boardData, stStage, tradeDate]);

  // A player can waive his trade bonus to let a trade through. If the bonuses
  // are all that stops this one, say whose.
  const bonusHolders = useMemo(() => {
    if (verdict.legal) return [];
    const paid = trade.players.filter((p) => {
      const c = boardData.contracts.find((x) => x.playerId === p.playerId && !x.deadMoney);
      return c && tradeBonusThisSeason(c, C, tradeDate) > 0;
    });
    if (!paid.length) return [];
    const ids = new Set(paid.map((p) => p.playerId));
    const without = {
      ...boardData,
      contracts: boardData.contracts.map((c) => (ids.has(c.playerId) ? { ...c, tradeKickerPct: undefined } : c)),
    };
    const { tpeUse: _t, exceptionUse: _e, ...plain } = trade;
    return judgeWithExceptions(without, plain, lg.moves).verdict.legal ? paid.map((p) => lg.playerName(p.playerId)) : [];
  }, [verdict, trade, boardData, lg, tradeDate]);

  const hasTrade = trade.players.length > 0 || Object.keys(pickSel).length > 0 || swapSel.length > 0;

  // The share card only exists while a trade is staged. Without this, "share"
  // with nothing staged was an open surface nobody could see: it rendered
  // nothing, ignored Escape, and switched the shortcut keys off.
  useEffect(() => {
    if (overlayKind === "share" && !hasTrade) setOverlay(null);
  }, [overlayKind, hasTrade]);

  // A selection names the team an asset leaves FROM, captured when it was
  // ticked. Undo or removing a move from the ledger can put the player or the
  // pick back somewhere else, and the stale leg kept being judged (and
  // executed) from a team that no longer had him. Drop what no longer holds.
  useEffect(() => {
    const teamOf = new Map(boardContracts.filter((c) => !c.deadMoney).map((c) => [c.playerId, c.teamId]));
    setSel((s) => {
      const keep = Object.entries(s).filter(([pid, mv]) => teamOf.get(pid) === mv.from);
      return keep.length === Object.keys(s).length ? s : Object.fromEntries(keep);
    });
    setPickSel((s) => {
      const keep = Object.entries(s).filter(([id, mv]) => lg.pickOwnerOf(id) === mv.from);
      return keep.length === Object.keys(s).length ? s : Object.fromEntries(keep);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardContracts, lg.moves]);

  // An asset ticked while its team was alone on the board points at its own
  // team (there was nowhere else). With one other team the row shows no
  // destination picker, so that selection could never be aimed: send it to
  // the first other team once there is one.
  useEffect(() => {
    const retarget = (s: Record<string, Sel>) => {
      let changed = false;
      const next: Record<string, Sel> = {};
      for (const [id, mv] of Object.entries(s)) {
        const other = mv.to === mv.from ? board.find((t) => t !== mv.from) : undefined;
        if (other) changed = true;
        next[id] = other ? { ...mv, to: other } : mv;
      }
      return changed ? next : s;
    };
    setSel(retarget);
    setPickSel(retarget);
  }, [board]);

  // Sticky tray: the deal summary follows you while you scroll rosters.
  const verdictRef = useRef<HTMLDivElement>(null);
  const trayVisible = useTrayVisible(verdictRef, hasTrade);
  /** His salary, plus the trade bonus on the side of the team that pays it,
   * so a side's lines add up to its total. */
  const salaryOf = (id: string, side: "to" | "from" = "from") => {
    const c = boardContracts.find((x) => x.playerId === id);
    return c ? (side === "to" ? arrivalSalary(c, C, tradeDate) : currentSalary(c)) : 0;
  };
  const docketTeams = useMemo(
    () =>
      buildDocket(
        trade.players,
        pickSel,
        verdict.teams,
        (id) => (stStage && id === stStage.playerId ? `${lg.playerName(id)} · S&T` : lg.playerName(id)),
        salaryOf,
        trade.tpeUse,
        swapSel,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trade, pickSel, swapSel, verdict, lg],
  );
  const trayHauls = useMemo<TrayHaul[]>(() => {
    const m: Record<string, { labels: string[]; tools: string[] }> = {};
    const row = (team: string) => (m[team] ??= { labels: [], tools: [] });
    for (const p of trade.players) row(p.to).labels.push(shortPlayerName(lg.playerName(p.playerId)));
    for (const [id, mv] of Object.entries(pickSel)) row(mv.to).labels.push(pickShareLabel(id));
    for (const s of swapSel) row(s.favoredTo).labels.push(`’${s.year - 2000} ${s.round === 1 ? "1st" : "2nd"} swap w/ ${s.otherTeam}`);
    for (const [team, use] of Object.entries(trade.tpeUse ?? {})) {
      row(team).tools.push(use.label ?? "TPE");
    }
    for (const [team, use] of Object.entries(trade.exceptionUse ?? {})) {
      row(team).tools.push(`${EXCEPTION_LABEL[use.exception]} exception`);
    }
    return Object.entries(m).map(([team, haul]) => ({ team, ...haul }));
  }, [trade, pickSel, swapSel, lg]);

  // Ted Stepien rule, against the FULL pick-ownership ledger: after this trade
  // (and every prior executed one), no team may lack a first-round pick in
  // consecutive future years.
  const stepienViolations = useMemo<ExtraBlock[]>(() => {
    const outBy: Record<string, string[]> = {};
    const inBy: Record<string, string[]> = {};
    const touched = new Set<string>();
    for (const [id, mv] of Object.entries(pickSel)) {
      (outBy[mv.from] ??= []).push(id);
      (inBy[mv.to] ??= []).push(id);
      touched.add(mv.from);
      touched.add(mv.to);
    }
    return [...touched]
      .map((t) => {
        const uncovered = lg.yearsWithoutFirst(t, outBy[t] ?? [], inBy[t] ?? []);
        if (!violatesStepien(uncovered)) return null;
        const outYears = (outBy[t] ?? [])
          .filter((id) => id.endsWith("|1"))
          .map((id) => Number(id.split("|")[1]));
        const finding = stepienFindingFor(t, uncovered, outYears);
        return finding ? stepienBlock(finding) : null;
      })
      .filter((x): x is ExtraBlock => !!x);
  }, [pickSel, lg]);

  // Player + pick value flowing in/out per team (for the fair-trade meter).
  const valueByTeam = useMemo(() => {
    const m: Record<string, { in: number; out: number }> = {};
    for (const p of trade.players) {
      const contract = lg.contracts.find((c) => c.playerId === p.playerId);
      const val = contract ? assetMeterValue(contract) : 0;
      (m[p.from] ??= { in: 0, out: 0 }).out += val;
      (m[p.to] ??= { in: 0, out: 0 }).in += val;
    }
    for (const [id, mv] of Object.entries(pickSel)) {
      const [origin, yearStr, round] = id.split("|");
      const val = pickValue(Number(yearStr), round === "1" ? 1 : 2, origin);
      (m[mv.from] ??= { in: 0, out: 0 }).out += val;
      (m[mv.to] ??= { in: 0, out: 0 }).in += val;
    }
    // A swap right: the favored team gains the option value, the grantor loses it.
    for (const s of swapSel) {
      const val = pickSwapValue(s.year, s.round, s.favoredTo, s.otherTeam);
      (m[s.favoredTo] ??= { in: 0, out: 0 }).in += val;
      (m[s.otherTeam] ??= { in: 0, out: 0 }).out += val;
    }
    return m;
  }, [trade, pickSel, swapSel, lg]);

  // A hard cap triggered earlier (MLE/BAE/S&T, sim or real July) binds later
  // trades too — the message says WHICH, because only one is undoable.
  const hardCapTradeViolations = useMemo(() => {
    const out: ExtraBlock[] = [];
    for (const t of verdict.teams) {
      const detail = hardCapDetailFor(t.teamId, lg.hardCapOf(t.teamId));
      if (detail && t.postTradeSalary > detail.line + 1) {
        out.push({
          kind: "hard_cap",
          team: t.teamId,
          source: detail.source,
          text:
            detail.source === "real"
              ? `${teamMeta(t.teamId).name} is hard-capped at ${fmtM(detail.line)} all season by a real move this offseason${detail.label ? ` (${detail.label})` : ""} — this trade would put them at ${fmtM(t.postTradeSalary)}.`
              : `${teamMeta(t.teamId).name} is hard-capped at ${fmtM(detail.line)} from a move you made this offseason — this trade would put them at ${fmtM(t.postTradeSalary)}.`,
        });
      }
    }
    return out;
  }, [verdict, lg]);

  // Sign-and-trade rules the board must speak while an S&T is staged.
  const stViolations = useMemo<string[]>(() => {
    if (!stStage) return [];
    const out: string[] = [];
    // Art. VII §8(e)(1)(v): a sign-and-trade contract has to be entered into
    // before the first day of the Regular Season. The engine has always had the rule
    // (validateSignAndTrade's beforeRegularSeason); the board never asked it.
    if (IN_SEASON)
      out.push(
        `A sign-and-trade contract has to be signed before the first day of the regular season (Art. VII §8(e)(1)(v)). The window opens again when the season ends.`,
      );
    const mv = sel[stStage.playerId];
    if (!mv || mv.to === mv.from || mv.from !== stStage.fromTeam) {
      out.push(
        `${stStage.playerName}'s sign-and-trade is staged — he has to be dealt away from ${teamMeta(stStage.fromTeam).name} for the re-sign to be legal (Art. VII §8(e)).`,
      );
      return out;
    }
    const dest = mv.to;
    const t = byTeam.get(dest);
    if (lg.capSheet(dest).tier === "second_apron")
      out.push(
        `${teamMeta(dest).name} is over the second apron — a second-apron team may not acquire a player by sign-and-trade (§2(e) row C).`,
      );
    const post = lg.teamSalary(dest) + (t?.incomingSalary ?? stStage.salary) - (t?.outgoingCapSalary ?? 0);
    if (post > C.firstApron + 1)
      out.push(
        `A sign-and-trade hard-caps ${teamMeta(dest).name} at the first apron — this deal leaves them at ${fmtM(post)}, over ${fmtM(C.firstApron)} (§2(e) row C). Send out more salary.`,
      );
    if (stStage.salary > stStage.ceiling + 1)
      out.push(
        `${teamMeta(stStage.fromTeam).name} can re-sign ${stStage.playerName} for at most ${fmtM(stStage.ceiling)} with his rights — lower the S&T salary.`,
      );
    if (swapSel.length)
      out.push("Pick swaps can't ride a sign-and-trade yet — clear the swap or run it as a separate deal.");
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stStage, sel, byTeam, swapSel, lg]);
  // Every block the engine didn't raise, in the order the verdict reads them.
  const extraBlocks = useMemo<ExtraBlock[]>(
    () => [...stepienViolations, ...hardCapTradeViolations, ...stViolations.map((text) => ({ kind: "sign_and_trade" as const, text }))],
    [stepienViolations, hardCapTradeViolations, stViolations],
  );
  const docketLegal = verdict.legal && extraBlocks.length === 0;
  // The provision behind the first block, in the order the verdict reads them:
  // the engine's violations, then Stepien, a standing hard cap, the
  // sign-and-trade rules.
  const blockedRule = useMemo(() => {
    const first = verdict.violations[0];
    if (first) return { provision: provisionForCheck(first), citation: first.citation };
    const block = extraBlocks[0];
    return block ? { provision: provision(EXTRA_BLOCK_PROVISION[block.kind]) } : null;
  }, [verdict, extraBlocks]);
  const docketChecks = useMemo(
    () =>
      buildChecks({
        legal: docketLegal,
        involved: verdict.teams.filter((t) => docketTeams.some((d) => d.teamId === t.teamId)),
        tpeUse: trade.tpeUse,
        violationReasons: verdict.violations.map((v) => v.reason),
        extraViolations: blockTexts(extraBlocks),
        hasFirsts: Object.keys(pickSel).some((id) => id.endsWith("|1")),
      }),
    [docketLegal, verdict, docketTeams, trade, pickSel, extraBlocks],
  );
  const docketFix = useMemo(
    () =>
      docketLegal
        ? null
        : explainBlocked(verdict, extraBlocks, C, lg.teamHolds, (t) => tpeLedger(lg.moves)[t] ?? [], bonusHolders).fixes[0] ?? null,
    [docketLegal, verdict, extraBlocks, lg, bonusHolders],
  );

  const executeTrade = () => {
    const names = trade.players.map((p) => shortPlayerName(lg.playerName(p.playerId)));
    const pickMoves = Object.entries(pickSel).map(([id, mv]) => ({ id, from: mv.from, to: mv.to }));
    // A staged sign-and-trade executes as ONE sign_trade move carrying every
    // leg of the deal the board built.
    if (stStage && sel[stStage.playerId] && sel[stStage.playerId]!.to !== stStage.fromTeam) {
      const dest = sel[stStage.playerId]!.to;
      const others = trade.players
        .filter((p) => p.playerId !== stStage.playerId)
        .map((p) => ({ playerId: p.playerId, to: p.to }));
      const returnSalary = others
        .filter((p) => p.to === stStage.fromTeam)
        .reduce((sum, p) => sum + salaryOf(p.playerId), 0);
      const senderOutgoing = stStage.byc
        ? Math.max(stStage.salary * 0.5, Math.min(stStage.salary, stStage.priorSalary))
        : stStage.salary;
      dispatchMove({
        kind: "sign_trade",
        label: `S&T: ${stStage.playerName} → ${dest} (${fmtM(stStage.salary)} × ${stStage.years}y${others.length ? ` +${others.length}` : ""}${pickMoves.length ? ` +${pickMoves.length} pk` : ""})`,
        playerId: stStage.playerId,
        playerName: stStage.playerName,
        toTeam: dest,
        salary: stStage.salary,
        years: stStage.years,
        fromTeam: stStage.fromTeam,
        returnPlayers: others.filter((p) => p.to === stStage.fromTeam).map((p) => p.playerId),
        players: others,
        picks: pickMoves,
        birdStatus: stStage.birdStatus,
        priorSalary: stStage.priorSalary,
        byc: stStage.byc,
        senderHardCapped: returnSalary > senderOutgoing + 1,
      });
      leagueToast(
        "Filed",
        `Sign-and-trade executed — ${stStage.playerName} re-signs and reports to ${teamMeta(dest).name}. Both front offices know what it cost.`,
      );
      setStStage(null);
      setSel({});
      setPickSel({});
      setSwapSel([]);
      return;
    }
    const swaps = swapSel.map((s) => ({ year: s.year, round: s.round, favoredTo: s.favoredTo, otherTeam: s.otherTeam }));
    const extras = [
      pickMoves.length ? `${pickMoves.length} pick${pickMoves.length > 1 ? "s" : ""}` : "",
      swaps.length ? `${swaps.length} swap${swaps.length > 1 ? "s" : ""}` : "",
    ].filter(Boolean);
    const extraTxt = extras.length ? ` +${extras.join(" +")}` : "";
    dispatchMove({
      kind: "trade",
      label: `Trade: ${names.length ? names.join(", ") : "picks"}${extraTxt}`,
      players: trade.players.map((p) => ({ playerId: p.playerId, to: p.to })),
      picks: pickMoves,
      pickSwaps: swaps.length ? swaps : undefined,
      // TPE plan chosen at staging rides along — the ledger and hard-cap
      // replay both read it back.
      tpeUse: trade.tpeUse,
      // So does an exception that took a player: a later signing has that
      // much less of it, and the hard-cap replay reads rows A and B off it.
      ...(trade.exceptionUse ? { exceptionUse: trade.exceptionUse as Record<string, ExceptionPlan> } : {}),
      // The day it was judged on, so the ledger can be re-judged on that day
      // when an earlier move is taken out.
      ...(tradeDay === "deadline" ? { day: "deadline" as const } : {}),
    });
    const teamsInvolved = new Set([
      ...trade.players.flatMap((p) => [p.from, p.to]),
      ...swaps.flatMap((s) => [s.favoredTo, s.otherTeam]),
    ]).size;
    leagueToast(
      "Filed",
      teamsInvolved >= 3
        ? `A ${teamsInvolved}-team special — ${names.join(", ") || "pick swaps and all"}. The fax machines are humming.`
        : `Trade executed — ${names.join(", ") || "picks"}${extras.length ? ` (+${extras.join(", ")})` : ""}. The league office thanks you.`,
    );
    setSel({});
    setPickSel({});
    setSwapSel([]);
  };

  const available = TEAM_IDS.filter((t) => !board.includes(t)).sort(byNickname);
  const sharePicks: DecodedPick[] = Object.entries(pickSel)
    .filter(([, mv]) => board.includes(mv.from) && board.includes(mv.to))
    .map(([id, mv]) => ({ id, from: mv.from, to: mv.to }));

  // The page's one top-level heading. It is in the HTML the server sends, before the saved
  // session loads, and it stays in the same place in every state below so it
  // is painted once and never moves.
  const headBlock = (
    <div>
      <h1 className="text-[26px] font-bold leading-tight tracking-tight">
        {headline.lead} <span className="underline-swipe">{headline.emph}</span>.
      </h1>
      {headline.sub && (
        <p className="mt-1 text-[13px] font-semibold text-[var(--accent-ink)]">{headline.sub}</p>
      )}
      <p className="mt-1 max-w-xl text-sm leading-relaxed text-[var(--muted)]">
        {headline.intro}
      </p>
    </div>
  );

  // First run: no team yet — the landing IS the team picker.
  if (!ready || board.length === 0) {
    return (
      <div className="pb-24">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">{headBlock}</div>
        {/* Picking a front office lands on ITS war room first — cap sheet,
            rotation, draft capital — whose Trade→ / Sign FAs→ CTAs deep-link
            back here with the team staged. Returning sessions skip the picker
            entirely (the board restores), so only fresh starts route away. */}
        {ready ? <TeamPicker onPick={(id) => router.push(`/team/${id}`)} /> : <div className="min-h-[50vh]" />}
      </div>
    );
  }

  return (
    <div className="pb-24">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        {headBlock}
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Trade as of" className="inline-flex overflow-hidden rounded-md border border-[var(--border)] text-[12px] font-semibold">
            {([
              ["today", `Today · ${shortDate(SIM_DATE).replace(/, \d{4}$/, "")}`],
              ["deadline", `Trade deadline · ${shortDate(TRADE_DEADLINE).replace(/, \d{4}$/, "")}`],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                role="radio"
                aria-checked={tradeDay === k}
                onClick={() => setTradeDay(k)}
                className={`px-2.5 py-1.5 ${tradeDay === k ? "bg-[var(--accent)] text-white" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setOverlay({ kind: "finder" })}
            className="rounded-md border border-[var(--accent)] px-3 py-1.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent)] hover:text-white"
          >
            Trade finder
          </button>
        </div>
      </div>
      {tradeDay === "deadline" && (
        <p className="-mt-3 mb-4 text-[12px] text-[var(--muted)]">
          Trading as of {shortDate(TRADE_DEADLINE)}: rosters and salaries are today&rsquo;s, and every trade freeze that lifts by then has lifted. {lockedNow - lockedAtDeadline} players
          locked today are free by the deadline; {lockedAtDeadline} still aren&rsquo;t.
        </p>
      )}

      {/* board controls */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {board.map((id) => (
          <span key={id} className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--panel)] py-1 pl-2 pr-1.5 text-[13px] font-medium">
            <TeamLogo id={id} size={16} />
            {teamMeta(id).name}
            <button onClick={() => removeTeam(id)} aria-label={`Remove ${teamMeta(id).name}`} className="rounded px-0.5 text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--tier-second_apron)]">✕</button>
          </span>
        ))}
        {board.length < 8 && (
          <select value="" onChange={(e) => e.target.value && addTeam(e.target.value)} className="rounded-md border border-dashed border-[var(--border-strong)] bg-transparent px-2 py-1 text-[13px] text-[var(--muted)] hover:border-[var(--text)]">
            <option value="">+ Add team</option>
            {available.map((id) => (
              <option key={id} value={id}>{teamMeta(id).name}</option>
            ))}
          </select>
        )}
        <button
          onClick={() => window.dispatchEvent(new CustomEvent("ota:pick-team"))}
          className="ml-auto rounded-md px-2 py-1 text-[12px] font-medium text-[var(--muted)] underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text)]"
          title="Back to the team picker"
        >
          Switch team
        </button>
      </div>

      {/* trade verdict — on desktop the panel itself pins under the header
          while you scroll rosters; on mobile the TradeTray overlay takes over */}
      {hasTrade && (
        <div ref={verdictRef} className="md:sticky md:top-[56px] md:z-10 md:bg-[var(--bg)] md:pb-2" style={{ scrollMarginTop: 60 }}>
          <TradeVerdict verdict={verdict} extraViolations={extraBlocks} bonusHolders={bonusHolders} valueByTeam={valueByTeam} tpeUse={trade.tpeUse} onExecute={executeTrade} onShare={() => setOverlay({ kind: "share" })} lg={lg} rule={blockedRule} executeLabel={stStage && trade.players.some((p) => p.playerId === stStage.playerId) ? "Execute sign & trade" : undefined} />
          <div className="mt-2">
            <TradeDocket teams={docketTeams} />
          </div>
          <div className="mt-2">
            <DocketWhy legal={docketLegal} checks={docketChecks} fix={docketFix} />
          </div>
        </div>
      )}
      {hasTrade && (
        <TradeTray
          hauls={trayHauls}
          legal={docketLegal}
          visible={trayVisible}
          onReview={() => verdictRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
          onShare={() => setOverlay({ kind: "share" })}
        />
      )}

      {/* staged sign-and-trade strip */}
      {stStage && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-md border border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_6%,transparent)] px-3 py-2 text-xs">
          <span className="rounded-[3px] bg-[var(--accent)] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-white">S&T staged</span>
          <span className="min-w-0 flex-1">
            <strong>{stStage.playerName}</strong> re-signs with {teamMeta(stStage.fromTeam).name} at{" "}
            <span className="tabular">{fmtM(stStage.salary)} × {stStage.years}y</span> and must be dealt away — build the trade below.
            {stStage.byc ? " Base-year comp applies to his outgoing value." : ""}
          </span>
          <button
            onClick={() => {
              setStStage(null);
              setSel((cur) => {
                const n = { ...cur };
                delete n[stStage.playerId];
                return n;
              });
            }}
            className="shrink-0 rounded-md border border-[var(--border)] px-2 py-1 font-semibold text-[var(--muted)] hover:text-[var(--text)]"
          >
            Cancel S&T
          </button>
        </div>
      )}

      {/* board */}
      {/* One card gets a wide centered stage, two split the width — a fixed
          three-track grid made early boards look like abandoned desk space. */}
      <div
        className={`mt-4 grid grid-cols-1 gap-4 ${
          board.length === 1
            ? "mx-auto w-full max-w-2xl"
            : board.length === 2
              ? "mx-auto w-full max-w-6xl md:grid-cols-2"
              : "md:grid-cols-2 xl:grid-cols-3"
        }`}
      >
        {board.map((id, i) => (
          <div key={id} data-egg-team={id} className="fade-up" style={{ animationDelay: `${i * 70}ms` }}>
          <TeamColumn
            teamId={id}
            board={board}
            lg={lg}
            flourish={flourishTeam === id}
            summary={byTeam.get(id)}
            sel={sel}
            onTogglePlayer={togglePlayer}
            onDest={setDest}
            picks={lg.picksOf(id)}
            pickSel={pickSel}
            onTogglePick={togglePick}
            onPickDest={setPickDest}
            onSign={(faId, st) => setOverlay({ kind: "sign", team: id, faId, st })}
            onExtend={(playerId, playerName) => setOverlay({ kind: "extend", team: id, playerId, playerName })}
            onWaive={(playerId, playerName) => setOverlay({ kind: "waive", team: id, playerId, playerName })}
            onWhoCanSign={(playerId) => setOverlay({ kind: "released", playerId })}
            stagedSt={stContract}
            tradeDate={tradeDate}
          />
          </div>
        ))}
      </div>

      {board.length >= 2 && (
        <PickSwapBuilder board={board} lg={lg} swaps={swapSel} onAdd={addSwap} onRemove={removeSwap} />
      )}

      {shortcutsOpen && (
        <div className="fixed inset-0 z-[70]" onClick={closeOverlay}>
          <div className="infobox fixed left-1/2 top-1/2 w-[300px] -translate-x-1/2 -translate-y-1/2" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-baseline justify-between">
              <span className="label !text-[10px] !text-[var(--accent-ink)]">Front-office shortcuts</span>
              <button onClick={closeOverlay} className="text-xs text-[var(--muted)] hover:text-[var(--text)]">✕</button>
            </div>
            <div className="space-y-2 text-[12.5px]">
              <div className="flex items-center justify-between"><span>Trade finder</span><span className="shortcut-key">T</span></div>
              <div className="flex items-center justify-between"><span>Sign a free agent</span><span className="shortcut-key">S</span></div>
              <div className="flex items-center justify-between"><span>Glossary</span><span className="shortcut-key">G</span></div>
              <div className="flex items-center justify-between"><span>Close anything</span><span className="shortcut-key">Esc</span></div>
              <div className="tear mt-2 flex items-center justify-between pt-2 text-[11px] text-[var(--muted)]">
                <span>Ask the commissioner</span>
                <span className="tabular">↑↑↓↓←→←→BA</span>
              </div>
            </div>
          </div>
        </div>
      )}
      {shareOpen && hasTrade && (
        <ShareCardModal
          trade={trade}
          picks={sharePicks}
          swaps={swapSel}
          verdict={verdict}
          extraViolations={extraBlocks}
          holdsOf={lg.teamHolds}
          nameOf={lg.playerName}
          salaryOf={salaryOf}
          onClose={closeOverlay}
        />
      )}
      {recap && (
        <OffseasonRecapModal
          moves={recap.moves}
          teams={recap.teams}
          onClose={closeOverlay}
          ownMoves={session.kind === "shared" ? session.ownMoves : 0}
          onRestoreOwn={() => {
            restoreOwnSession();
            closeOverlay();
          }}
          onShare={() => {
            void navigator.clipboard?.writeText(window.location.href).catch(() => {});
          }}
        />
      )}
      {signFor && (
        <SignDrawer
          team={signFor.team}
          initialId={signFor.faId}
          initialSt={signFor.st}
          lg={lg}
          onClose={closeOverlay}
          onStageSt={(st) => {
            // His old team must be on the board: the re-sign sits on its
            // books and the trade leaves from it. On a full board there is no
            // seat, and `[...b, team].slice(0, 8)` used to drop the team it
            // had just added, leaving a staged deal whose first leg the
            // verdict never saw.
            if (!board.includes(st.fromTeam) && board.length >= MAX_BOARD) {
              leagueToast("Board is full", `A sign-and-trade needs ${teamMeta(st.fromTeam).name} on the board. Take a team off, then stage it again.`);
              return;
            }
            setStStage(st);
            setBoard((b) => (b.includes(st.fromTeam) ? b : [...b, st.fromTeam]));
            // Preselect him outbound if a destination already exists;
            // otherwise he waits for one (see the retarget effect).
            const dest = board.find((t) => t !== st.fromTeam);
            setSel((cur) => ({ ...cur, [st.playerId]: { from: st.fromTeam, to: dest ?? st.fromTeam } }));
            closeOverlay();
          }}
        />
      )}
      {extendFor && <ExtendDrawer playerId={extendFor.playerId} playerName={extendFor.playerName} team={extendFor.team} lg={lg} onClose={closeOverlay} />}
      {waiveFor && <WaiveDrawer playerId={waiveFor.playerId} playerName={waiveFor.playerName} team={waiveFor.team} lg={lg} onClose={closeOverlay} onReleased={() => setOverlay({ kind: "released", playerId: waiveFor.playerId })} />}
      {releasedFor && (
        <ReleasedDrawer
          fa={releasedFor}
          lg={lg}
          onClose={closeOverlay}
          onSign={(team) => {
            addTeam(team);
            setOverlay({ kind: "sign", team, faId: releasedFor.playerId });
          }}
        />
      )}
      {finderOpen && <TradeFinderDrawer board={board} lg={lg} tradeDate={tradeDate} onClose={closeOverlay} onLoad={loadTradePackage} />}
    </div>
  );
}

const SWAP_SELECT =
  "rounded-[4px] border border-[var(--border)] bg-[var(--panel)] px-1 py-1 text-[11px] font-medium text-[var(--text)]";

/** Builder for user-created pick swaps: pick two board teams, a round and a
 *  year they BOTH still control, and who takes the more favorable pick. A swap
 *  is a right — it doesn't move a pick, so it never breaks Stepien coverage. */
function PickSwapBuilder({
  board,
  lg,
  swaps,
  onAdd,
  onRemove,
}: {
  board: string[];
  lg: LG;
  swaps: PickSwap[];
  onAdd: (s: PickSwap) => void;
  onRemove: (key: string) => void;
}) {
  const [favoredTo, setFavoredTo] = useState(board[0]!);
  const [otherTeam, setOtherTeam] = useState(board.find((t) => t !== board[0]) ?? board[0]!);
  const [round, setRound] = useState<1 | 2>(1);
  const [year, setYear] = useState<number | "">("");

  // Keep the two team selects valid (and distinct) as the board changes.
  useEffect(() => {
    if (!board.includes(favoredTo)) setFavoredTo(board[0]!);
  }, [board, favoredTo]);
  useEffect(() => {
    if (otherTeam === favoredTo || !board.includes(otherTeam))
      setOtherTeam(board.find((t) => t !== favoredTo) ?? favoredTo);
  }, [board, favoredTo, otherTeam]);

  // Years where BOTH teams still control their OWN pick of this round — an owed
  // or already-swapped pick can't be put into a new swap.
  const years = useMemo(() => {
    const own = (team: string) =>
      new Set(
        lg
          .picksOf(team)
          .filter((p) => p.origin === team && p.round === round)
          .map((p) => p.year),
      );
    const a = own(favoredTo);
    const b = own(otherTeam);
    return [...a].filter((y) => b.has(y)).sort((x, y) => x - y);
  }, [favoredTo, otherTeam, round, lg]);
  useEffect(() => {
    if (year === "" || !years.includes(year as number)) setYear(years[0] ?? "");
  }, [years, year]);

  const dupe =
    year !== "" &&
    swaps.some(
      (s) =>
        s.year === year &&
        s.round === round &&
        ((s.favoredTo === favoredTo && s.otherTeam === otherTeam) ||
          (s.favoredTo === otherTeam && s.otherTeam === favoredTo)),
    );
  const canAdd = year !== "" && favoredTo !== otherTeam && !dupe;

  return (
    <details className="panel mt-4 p-4">
      <summary className="cursor-pointer text-sm font-semibold">
        Pick swaps{" "}
        <span className="font-normal text-[var(--muted)]">— give a team the right to swap firsts</span>
      </summary>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-0.5">
          <span className="label !text-[9px]">Round</span>
          <select value={round} onChange={(e) => setRound(Number(e.target.value) as 1 | 2)} className={SWAP_SELECT}>
            <option value={1}>1st</option>
            <option value={2}>2nd</option>
          </select>
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="label !text-[9px]">Year</span>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            disabled={!years.length}
            className={SWAP_SELECT}
          >
            {years.length ? (
              years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))
            ) : (
              <option value="">—</option>
            )}
          </select>
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="label !text-[9px]">Favored (takes better)</span>
          <select value={favoredTo} onChange={(e) => setFavoredTo(e.target.value)} className={SWAP_SELECT}>
            {[...board].sort(byNickname).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <span className="pb-1.5 text-[var(--muted)]">⇄</span>
        <label className="flex flex-col gap-0.5">
          <span className="label !text-[9px]">With</span>
          <select value={otherTeam} onChange={(e) => setOtherTeam(e.target.value)} className={SWAP_SELECT}>
            {[...board]
              .filter((t) => t !== favoredTo)
              .sort(byNickname)
              .map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
          </select>
        </label>
        <button
          disabled={!canAdd}
          onClick={() => canAdd && onAdd({ year: year as number, round, favoredTo, otherTeam })}
          className="rounded-[4px] border border-[var(--tier-taxpayer)] px-2.5 py-1 text-[11px] font-semibold text-[var(--tier-taxpayer)] disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: "color-mix(in srgb, var(--tier-taxpayer) 9%, transparent)" }}
        >
          Add swap
        </button>
      </div>
      {!years.length && (
        <div className="mt-2 text-[11px] text-[var(--muted)]">
          These two teams don’t both still control a {round === 1 ? "first" : "second"} they could
          swap — one has already traded away every year.
        </div>
      )}
      {dupe && <div className="mt-2 text-[11px] text-[var(--muted)]">That swap is already staged.</div>}
      {swaps.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1">
          {swaps.map((s) => (
            <span
              key={swapKey(s)}
              className="tabular inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                borderColor: "var(--tier-taxpayer)",
                color: "var(--tier-taxpayer)",
                background: "color-mix(in srgb, var(--tier-taxpayer) 9%, transparent)",
              }}
              title={`${s.favoredTo} takes the more favorable of the two ${s.year} ${s.round === 1 ? "firsts" : "seconds"}; ${s.otherTeam} gets the other. Est. swap value ${pickSwapValue(s.year, s.round, s.favoredTo, s.otherTeam)}.`}
            >
              ’{s.year - 2000} {s.round === 1 ? "1st" : "2nd"}: {s.favoredTo} ⇄ {s.otherTeam}
              <button
                onClick={() => onRemove(swapKey(s))}
                className="text-[var(--muted)] hover:text-[var(--text)]"
                aria-label="Remove swap"
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
    </details>
  );
}

function TradeVerdict({
  verdict,
  extraViolations = [],
  bonusHolders = [],
  valueByTeam = {},
  tpeUse,
  onExecute,
  onShare,
  lg,
  executeLabel,
  rule,
}: {
  /** The provision behind the first thing blocking this trade, and the
   * engine's own citation for when the index has no entry for it. */
  rule?: { provision?: Provision; citation?: string } | null;
  verdict: ReturnType<typeof validateTrade>;
  extraViolations?: ExtraBlock[];
  /** Players whose trade bonuses are all that stops the trade. */
  bonusHolders?: readonly string[];
  valueByTeam?: Record<string, { in: number; out: number }>;
  tpeUse?: Trade["tpeUse"];
  onExecute: () => void;
  onShare: () => void;
  lg: LG;
  executeLabel?: string;
}) {
  const legal = verdict.legal && extraViolations.length === 0;
  const firstReason = verdict.violations[0]?.reason ?? extraViolations[0]?.text;
  const color = legal ? "var(--tier-below_cap)" : "var(--tier-second_apron)";
  // Count staged trades once per verdict panel, not per roster tweak.
  useEffect(() => {
    track("trade_staged", { result: legal ? "legal" : "blocked" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The cap-nerd detail: on legal deals, how close did the tightest leg come?
  const margins = verdict.teams
    .filter((t) => t.incomingSalary > 0)
    .flatMap((t) => (t.pieces ? t.pieces.filter((p) => p.in.length).map((p) => p.maxIncoming - p.incomingSalary) : [t.maxIncomingAllowed - matchableIncoming(t)]));
  const minMargin = margins.length ? Math.min(...margins) : Infinity;
  const tpeDetails = verdict.teams
    .filter((t) => (t.tpeAbsorbed ?? 0) > 0)
    .map((t) => {
      const use = tpeUse?.[t.teamId];
      return `${t.teamId} uses ${fmtM(t.tpeAbsorbed!)} ${use?.label ?? "TPE"}`;
    })
    .concat(
      verdict.teams
        .filter((t) => (t.exceptionAbsorbed ?? 0) > 0 && t.exceptionUsed)
        .map((t) => `${t.teamId} takes ${fmtM(t.exceptionAbsorbed!)} into its ${EXCEPTION_LABEL[t.exceptionUsed!]} exception`),
    )
    .concat(verdict.teams.filter((t) => t.pieces).map((t) => `${t.teamId} matches in ${t.pieces!.length} parts: ${piecesText(t)}`));
  const tpeSummary = legal && tpeDetails.length ? tpeDetails.join(" · ") : null;
  const clearedBy =
    legal && !tpeSummary && minMargin < 999_500
      ? minMargin < 1_000
        ? "clears matching to the dollar"
        : `clears matching by $${Math.floor(minMargin / 1_000)}k`
      : null;
  const [showFix, setShowFix] = useState(false);
  const explainer = useMemo(
    () => (legal ? null : explainBlocked(verdict, extraViolations, C, lg.teamHolds, (t) => tpeLedger(lg.moves)[t] ?? [], bonusHolders)),
    [legal, verdict, extraViolations, lg, bonusHolders],
  );
  const triggers = useMemo(
    () => (legal ? tradeConsequences(verdict.teams, tpeUse, lg.teamHolds, verdict.checks) : []),
    [legal, verdict, tpeUse, lg],
  );
  const hasFix = !!explainer && (explainer.subject.length > 0 || explainer.fixes.length > 0);
  const valTeams = Object.entries(valueByTeam).filter(([, v]) => v.in > 0 || v.out > 0);
  const maxNet = Math.max(1, ...valTeams.map(([, v]) => Math.abs(v.in - v.out)));
  const totalVal = Math.max(1, ...valTeams.map(([, v]) => v.in + v.out));
  const fairness = maxNet / totalVal; // 0 = perfectly even
  const fairLabel = fairness < 0.15 ? "Even value" : fairness < 0.4 ? "Slight edge" : "Lopsided";
  return (
    <div className="panel overflow-hidden" style={{ borderLeft: `3px solid ${color}` }}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            key={`${legal}-${firstReason ?? ""}`}
            className="stamp stamp-in shrink-0 text-[12px]"
            style={{ color }}
          >
            {legal ? "Legal trade" : "Blocked"}
          </span>
          {!legal && (
            <div className="min-w-0 text-sm leading-snug text-[var(--text)]">{firstReason}</div>
          )}
          {(tpeSummary || clearedBy) && (
            <span
              className="tabular min-w-0 truncate text-[11px] font-semibold text-[var(--tier-taxpayer)]"
              title={tpeSummary ?? "Smallest salary-matching margin in the deal"}
            >
              {tpeSummary ?? clearedBy}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {hasFix && (
            <button
              onClick={() => setShowFix((v) => !v)}
              className="rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-1.5 text-sm font-semibold text-[var(--accent-ink)] hover:border-[var(--accent)]"
              aria-expanded={showFix}
            >
              Make it work {showFix ? "▾" : "▸"}
            </button>
          )}
          <button
            onClick={onShare}
            className="rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-1.5 text-sm font-semibold text-[var(--text)] hover:border-[var(--text)]"
            title="Share this verdict as a card"
          >
            Share card
          </button>
          {legal && (
            <button
              onClick={onExecute}
              className="rounded-md px-3.5 py-1.5 text-sm font-semibold text-white hover:brightness-95"
              style={{ background: color }}
            >
              {executeLabel ?? "Execute trade"}
            </button>
          )}
        </div>
      </div>
      {/* The rule itself. The engine has always attached a citation to every
          check; this panel printed the reason and dropped it, so a blocked
          trade named no article or section unless the reason happened to. */}
      {!legal && rule && (rule.provision || rule.citation) && (
        <div key={rule.provision?.id ?? rule.citation} className="fade-up rule bg-[var(--panel-2)]/30 px-4 py-2.5">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="label !text-[10px]">The rule</span>
            <span className="tabular text-[11.5px] font-semibold">
              {rule.provision ? (rule.provision.text ? `2023 CBA ${rule.provision.cite}` : rule.provision.cite) : rule.citation}
            </span>
            {rule.provision && (
              <Link href={`/rules#${rule.provision.id}`} className="text-[11.5px] font-semibold text-[var(--accent-ink)] hover:underline">
                {rule.provision.name} →
              </Link>
            )}
          </div>
          {rule.provision?.text && (
            <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-[var(--muted)]">&ldquo;{rule.provision.text}&rdquo;</p>
          )}
        </div>
      )}
      {triggers.length > 0 && (
        <div className="rule bg-[var(--panel-2)]/30 px-4 py-2.5">
          <MoveTriggers items={triggers} />
        </div>
      )}
      {showFix && explainer && (
        <div className="fade-up rule bg-[var(--panel-2)]/40 px-4 py-3">
          {explainer.subject.map((line, i) => (
            <p key={i} className="mb-2 max-w-3xl text-[12.5px] leading-relaxed text-[var(--text)]">
              {line}
            </p>
          ))}
          {explainer.fixes.length > 0 && (
            <>
              <div className="label mb-1.5 !text-[10px]">Routes to legal</div>
              <ul className="max-w-3xl space-y-1.5">
                {explainer.fixes.map((fix, i) => (
                  <li key={i} className="flex gap-2 text-[12.5px] leading-relaxed">
                    <span className="shrink-0 font-bold text-[var(--accent-ink)]">{i + 1}.</span>
                    <span>{fix}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {valTeams.length >= 2 && (
        <div className="rule flex flex-wrap items-center gap-x-5 gap-y-1 bg-[var(--panel-2)]/50 px-4 py-2 text-xs">
          <Term k="trade_value" underline className="label">{fairLabel}</Term>
          {valTeams.map(([t, v]) => {
            const f1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
            const net = Math.round((v.in - v.out) * 10) / 10;
            const c = net > 0 ? "var(--tier-below_cap)" : net < 0 ? "var(--tier-second_apron)" : "var(--muted)";
            return (
              <span key={t} className="tabular text-[11.5px]">
                <span className="font-semibold">{t}</span>{" "}
                <span style={{ color: c }}>{net > 0 ? "+" : ""}{f1(net)}</span>
                <span className="text-[var(--muted)]"> · in {f1(v.in)} / out {f1(v.out)}</span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TeamColumn({
  teamId,
  board,
  lg,
  flourish = false,
  summary,
  sel,
  onTogglePlayer,
  onDest,
  picks,
  pickSel,
  onTogglePick,
  onPickDest,
  onSign,
  onExtend,
  onWaive,
  onWhoCanSign,
  stagedSt,
  tradeDate,
}: {
  tradeDate: string;
  teamId: string;
  board: string[];
  lg: LG;
  /** Play the logo scene once — set when this team just joined the board. */
  flourish?: boolean;
  summary?: TeamTradeSummary;
  sel: Record<string, Sel>;
  onTogglePlayer: (id: string, from: string) => void;
  onDest: (id: string, to: string) => void;
  picks: { id: string; label: string; origin: string; year: number; round: 1 | 2 }[];
  pickSel: Record<string, Sel>;
  onTogglePick: (id: string, from: string) => void;
  onPickDest: (id: string, to: string) => void;
  onSign: (faId?: string, st?: boolean) => void;
  onExtend: (playerId: string, playerName: string) => void;
  onWaive: (playerId: string, playerName: string) => void;
  onWhoCanSign: (playerId: string) => void;
  /** A staged sign-and-trade contract that belongs on THIS team's ledger. */
  stagedSt?: Contract | null;
}) {
  const meta = teamMeta(teamId);
  const committed = lg.teamSalary(teamId);
  const holds = lg.teamHolds(teamId);
  // Exceptions gate on APRON salary (signed money only); cap room still
  // burns through kept holds. Feed state carries how July actually went:
  // room teams lost their MLEs/BAE, and spent exceptions stay spent.
  const power = spendingPower(committed + holds, C, {
    apronSalary: lg.capSheet(teamId).apronSalary,
    roomTeam: feedStateOf(teamId).roomTeam,
    ...exceptionClock(lg.moves, teamId),
  });
  const baseRoster = lg.roster(teamId);
  // The staged S&T player sits on his old team's books like anyone else —
  // selectable, priced at the staged rate, wearing the S&T tag below.
  const roster =
    stagedSt && stagedSt.teamId === teamId && !baseRoster.some((c) => c.playerId === stagedSt.playerId)
      ? [...baseRoster, stagedSt]
      : baseRoster;
  const others = board.filter((t) => t !== teamId);
  // Whether the staged trade moves salary on or off this team. The engine
  // returns a summary for every team on the board, traded or not, and its
  // post-trade figure is apron salary: comparing that with signed salary put a
  // "post-trade" tick on any untouched team that carries an apron add-back.
  const inTrade = !!summary && (summary.outgoingSalary > 0 || summary.incomingSalary > 0);
  const pre = summary?.preTradeSalary ?? committed;
  const post = summary?.postTradeSalary ?? pre;
  // Cap charge = actual salary + free-agent holds — the Team Salary basis for
  // cap room. Tier badges and the thermometer's solid bar use holds-excluded
  // salary (Apron Team Salary basis).
  const capCharge = committed + holds;
  const capRoom = C.salaryCap - capCharge;
  const ownFAs = lg
    .freeAgents()
    // Not one it let go this season: it has no hold on him and no rights.
    .filter((f) => f.priorTeam === teamId && !f.terminated)
    .sort((a, b) => b.hold - a.hold);
  const deadRows = deadMoneyOf(lg.contracts, teamId);
  const unsigned = new Set(lg.freeAgents().filter((f) => f.terminated && f.priorTeam === teamId).map((f) => f.playerId));

  // MLE / exception consumption from this offseason's signings.
  const exceptionUsed: Partial<Record<MechanismId, number>> = {};
  for (const mv of lg.moves) {
    if (mv.kind === "sign" && mv.teamId === teamId && mv.mechanism) {
      exceptionUsed[mv.mechanism] = (exceptionUsed[mv.mechanism] ?? 0) + mv.salary;
    }
  }
  // A hard cap the team ALREADY carries (real July moves or session moves)
  // binds every tool — the same clamp the team page and the sign drawer
  // apply, so the chip can't advertise money the drawer would refuse.
  const liveHardCap = lg.hardCapOf(teamId);
  // Hard caps are tested on apron salary — signed money plus the CBA's
  // add-backs — which the cap sheet carries.
  const apronNow = lg.capSheet(teamId).apronSalary;
  const line = (m: Parameters<typeof mechanismReach>[0]) => mechanismReach(m, apronNow, liveHardCap);

  return (
    <div className="panel overflow-hidden">
      {/* header */}
      <div className="flex items-start justify-between gap-2 px-4 pt-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <TeamLogo id={teamId} size={30} flourish={flourish} />
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold leading-tight">
              <Link href={`/team/${teamId}`} className="hover:underline decoration-[var(--border-strong)] underline-offset-2" title={`${meta.name} team page`}>
                {meta.name}
              </Link>
              {post < C.minTeamSalary && (
                <Term k="team_floor" extra={`${meta.name} sit ${fmtM(C.minTeamSalary - post)} below the ${fmtM(C.minTeamSalary)} floor.`}>
                  <span className="ml-1.5 rounded-[3px] px-1 py-px align-middle text-[8.5px] font-bold tracking-[0.05em]" style={{ color: "var(--tier-taxpayer)", background: "color-mix(in srgb, var(--tier-taxpayer) 14%, transparent)" }}>
                    BELOW FLOOR
                  </span>
                </Term>
              )}
            </div>
            <div className="tabular mt-0.5 text-xs text-[var(--muted)]">
              <Term k="committed_salary" extra={`${meta.name} have ${fmtFull(post)} in guaranteed 2026-27 salary.`}>
                <span className="total-rule">{fmtFull(post)}</span>
              </Term>
              {post !== pre && <span> ({post > pre ? "+" : ""}{fmtM(post - pre)})</span>}
              {holds > 0 && (
                <Term k="cap_hold" extra={`${fmtM(holds)} of free-agent holds currently count on this sheet.`}>
                  <span className="term-underline"> · +{fmtM(holds)} holds</span>
                </Term>
              )}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {/* Tier badge = APRON status: signed salary only, holds excluded. */}
          <Term k={classifyTier(post, C)}>
            <TierBadge tier={classifyTier(post, C)} />
          </Term>
          <Link
            href={`/team/${teamId}`}
            className="whitespace-nowrap rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]"
            title={`Open the ${meta.name} team page`}
          >
            Team view →
          </Link>
        </div>
      </div>

      <div className="px-4 pt-3">
        {/* Solid = signed salary (the basis the Tax/1A/2A ticks actually
            judge, per Apron Team Salary §2(e)(1)(iv)); hatch = kept holds
            (cap room only, §4(a)(2)). Ghost marks post-trade salary on the
            same holds-excluded basis. */}
        <Thermometer
          salary={committed}
          apronSalary={lg.capSheet(teamId).apronSalary}
          holds={holds}
          ghost={summary && inTrade && summary.postTradeSalary !== committed ? summary.postTradeSalary : undefined}
          c={C}
        />
      </div>

      {/* four-season commitments */}
      <div className="mx-4 mt-2.5 grid grid-cols-4 divide-x divide-[var(--border)] overflow-hidden rounded-md border border-[var(--border)]">
        {lg.multiYear(teamId).map((y) => {
          const pct = Math.max(4, Math.min(100, (y.salary / y.cap) * 100));
          const over = y.salary > y.cap;
          return (
            <Term
              key={y.year}
              k="committed_salary"
              extra={`${y.year}: ${fmtFull(y.salary)} committed across ${y.players} players${y.options ? `, ${fmtFull(y.options)} of it in options still to be decided` : ""}${y.open ? `, ${fmtFull(y.open)} of it not guaranteed yet` : ""} (projected cap ${fmtM(y.cap)}).`}
              className="block bg-[var(--panel-2)]/40 px-1.5 py-1.5 text-center"
            >
              <div className="label !text-[9px]">’{y.year.slice(2)}</div>
              <div className="tabular text-[11px] font-semibold">{fmtM(y.salary)}</div>
              <div className="mx-auto mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--border)]">
                <div className="h-full" style={{ width: `${pct}%`, background: over ? "var(--tier-first_apron)" : "var(--border-strong)" }} />
              </div>
            </Term>
          );
        })}
      </div>

      {/* spending tools */}
      <div className="flex flex-wrap gap-1 px-4 pt-2.5">
        {power.mechanisms.filter((m) => m.id !== "tpmle" || line(m) > 0).map((m) => {
          const used = exceptionUsed[m.id] ?? 0;
          // m.maxSalary is ALREADY net of this session's exception use (spendingPower
          // subtracts `consumed`, which includes these signings). Don't subtract
          // `used` again — that double-counts and understates what's left. `used`
          // is kept only to annotate the tooltip.
          const remaining = Math.max(0, Math.min(m.maxSalary, line(m)));
          // The minimum is NOT a finite pool — any team can sign unlimited
          // minimums (roster spots are the only limit), so the amount shown is
          // just the largest single min contract. Never frame it as depleting.
          const depletes = used > 0 && m.id !== "minimum";
          return (
            <Term
              key={m.id}
              k={m.id}
              extra={depletes ? `${fmtM(used)} already used this offseason; ${fmtM(remaining)} left.` : undefined}
            >
              <span
                className="tabular inline-block rounded-[4px] border bg-[var(--panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]"
                style={{ borderColor: depletes ? "var(--tier-taxpayer)" : "var(--border)" }}
              >
                {m.label} <span className="font-semibold text-[var(--text)]">{fmtM(remaining)}</span>
                {depletes ? " left" : ""}
              </span>
            </Term>
          );
        })}
        {(tpeLedger(lg.moves)[teamId] ?? []).slice(0, 2).map((tpe) => (
          <Term
            key={tpe.label + tpe.expires}
            k="tpe"
            extra={`${fmtM(tpe.amount)} absorbable · expires ${tpe.expires}${
              tpe.firstApronCap
                ? " · using it hard-caps at the first apron (row F)"
                : tpe.signAndTrade
                  ? " · came from a sign-and-trade, so using it hard-caps at the second apron (row J)"
                : tpe.preExisting
                  ? " · arose this offseason — no first-apron hard cap until next season"
                  : " · minted this offseason"
            }`}
          >
            <span
              className="tabular inline-block rounded-[4px] border border-dashed bg-[var(--panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]"
              style={{ borderColor: "var(--border-strong)" }}
            >
              {tpe.label} <span className="font-semibold text-[var(--text)]">{fmtM(tpe.amount)}</span>
            </span>
          </Term>
        ))}
      </div>

      <div className="px-4 pt-3">
        <button onClick={() => onSign()} className="w-full rounded-md border border-[var(--tier-below_cap)] px-2 py-1.5 text-xs font-semibold text-[var(--tier-below_cap)] hover:bg-[color-mix(in_srgb,var(--tier-below_cap)_10%,transparent)]">
          Sign a free agent
        </button>
      </div>

      {summary && (summary.outgoingSalary > 0 || summary.incomingSalary > 0) && (
        <div className="mx-4 mt-3 grid grid-cols-2 divide-x divide-[var(--border)] overflow-hidden rounded-md border border-[var(--border)] text-xs">
          <div className="bg-[var(--panel-2)]/40 px-2.5 py-1.5">
            <div className="label !text-[9px]">Sends out</div>
            <div className="tabular mt-0.5 font-semibold">{fmtM(summary.outgoingSalary)}</div>
          </div>
          <div className="bg-[var(--panel-2)]/40 px-2.5 py-1.5">
            <div className="label !text-[9px]">Takes back · max {fmtM(summary.maxIncomingAllowed)}</div>
            <div className="tabular mt-0.5 font-semibold">{fmtM(summary.incomingSalary)}</div>
          </div>
        </div>
      )}

      {/* roster */}
      <div className="mt-3 max-h-[300px] overflow-y-auto border-t border-[var(--border)]">
        {roster.map((c) => {
          const mv = sel[c.playerId];
          const out = !!mv;
          return (
            <div
              key={c.playerId}
              className="ledger-row flex items-center justify-between gap-2 border-b border-[var(--border)]/60 px-4 py-[7px] text-[13.5px] leading-none transition-colors"
              style={{ background: out ? "color-mix(in srgb, var(--tier-second_apron) 9%, transparent)" : undefined }}
            >
              <button onClick={() => onTogglePlayer(c.playerId, teamId)} className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-[var(--accent-ink)]" disabled={others.length === 0}>
                <ImpactPill c={c} />
                <PosBadge playerId={c.playerId} />
                <span className="truncate">{c.playerName}</span>
                {!tradeableOn(c, tradeDate) && (
                  <Term
                    k="no_trade"
                    extra={`${c.playerName}: ${c.restriction}.${c.restrictionCite ? ` (${c.restrictionCite.replace("2023 CBA ", "")})` : ""}`}
                    className="shrink-0"
                  >
                    <span className="rounded-[3px] px-1 py-px text-[8.5px] font-bold tracking-[0.05em]" style={{ color: "var(--tier-second_apron)", background: "color-mix(in srgb, var(--tier-second_apron) 12%, transparent)" }}>
                      {c.tradeableFrom ? `LOCKED · ${shortDate(c.tradeableFrom).replace(/, \d{4}$/, "").toUpperCase()}` : "NO-TRADE"}
                    </span>
                  </Term>
                )}
                {c.vetoReason && (
                  <Term k="trade_veto" extra={`${c.playerName} ${c.vetoReason}.`} className="shrink-0">
                    <span className="rounded-[3px] px-1 py-px text-[8.5px] font-bold tracking-[0.05em]" style={{ color: "var(--tier-taxpayer)", background: "color-mix(in srgb, var(--tier-taxpayer) 12%, transparent)" }}>VETO</span>
                  </Term>
                )}
                <GuaranteeTag c={c} day={tradeDate} />
                {stagedSt && c.playerId === stagedSt.playerId && (
                  <span className="rounded-[3px] px-1 py-px text-[8.5px] font-bold tracking-[0.05em]" style={{ color: "var(--accent-ink)", background: "color-mix(in srgb, var(--accent) 14%, transparent)" }} title="Staged sign-and-trade — re-signs at this rate and must be dealt away">S&T</span>
                )}
              </button>
              <div className="flex shrink-0 items-center gap-2">
                {out && others.length > 1 ? (
                  <select value={mv.to} onChange={(e) => onDest(c.playerId, e.target.value)} className="rounded border border-[var(--border)] bg-[var(--panel)] px-1 py-0.5 text-[10px]">
                    {[...others].sort(byNickname).map((t) => <option key={t} value={t}>→ {t}</option>)}
                  </select>
                ) : (
                  out && <span className="tabular text-[10px] font-bold text-[var(--tier-second_apron)]">→ {mv.to}</span>
                )}
                {!out && currentSalary(c) > 0 && isExtensionEligible(c.playerName) && (
                  <button onClick={() => onExtend(c.playerId, c.playerName)} title="Extend this contract" className="rounded-[3px] border border-[var(--border)] px-1 py-px text-[8.5px] font-bold tracking-[0.05em] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent-ink)]">
                    EXT
                  </button>
                )}
                {!out && currentSalary(c) > 0 && !(stagedSt && c.playerId === stagedSt.playerId) && (
                  <button onClick={() => onWaive(c.playerId, c.playerName)} title="Waive or buy out this player" aria-label={`Waive or buy out ${c.playerName}`} className="rounded-[3px] border border-[var(--border)] px-1 py-px text-[8.5px] font-bold tracking-[0.05em] text-[var(--muted)] hover:border-[var(--tier-second_apron)] hover:text-[var(--tier-second_apron)]">
                    WAIVE
                  </button>
                )}
                <span className="tabular w-14 text-right text-xs text-[var(--muted)]">{currentSalary(c) > 0 ? fmtM(currentSalary(c)) : "—"}</span>
              </div>
            </div>
          );
        })}
      </div>

      {ownFAs.length > 0 && (
        <div className="border-t border-[var(--border)] px-4 py-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <Term k="cap_hold" underline className="label">Free agents · holds</Term>
            <span className={`tabular text-[10px] font-semibold ${capRoom > 0 ? "text-[var(--tier-below_cap)]" : "text-[var(--muted)]"}`}>
              {ownFAs.length >= 3 && ownFAs.every((fa) => fa.renounced)
                ? "scorched earth"
                : capRoom > 0
                  ? `room ${fmtM(capRoom)}`
                  : `${fmtM(holds)} in holds`}
            </span>
          </div>
          <div className="max-h-[168px] space-y-px overflow-y-auto">
            {ownFAs.map((fa) => (
              <div key={fa.playerId} className="flex items-center justify-between gap-2 py-[3px] text-xs">
                <PosBadge playerId={fa.playerId} />
                <span className={`min-w-0 flex-1 truncate ${fa.renounced ? "text-[var(--muted)] line-through" : ""}`} title={`${fmtM(fa.lastSalary)} last salary`}>
                  {fa.playerName}
                </span>
                <span className="tabular shrink-0 text-[var(--muted)]">{fa.renounced ? "—" : fmtM(fa.hold)}</span>
                <button
                  onClick={() => onSign(fa.playerId)}
                  title={`Open the signing sheet for ${fa.playerName}`}
                  className="shrink-0 rounded-[4px] border border-[var(--tier-below_cap)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.05em] text-[var(--tier-below_cap)] hover:bg-[color-mix(in_srgb,var(--tier-below_cap)_10%,transparent)]"
                >
                  Sign
                </button>
                {canSignAndTrade(fa) && (
                  <button
                    onClick={() => onSign(fa.playerId, true)}
                    title={`Sign-and-trade ${fa.playerName} away — pick a destination, take a return package back`}
                    className="shrink-0 rounded-[4px] border border-[var(--accent)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.05em] text-[var(--accent-ink)] hover:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]"
                  >
                    S&T
                  </button>
                )}
                {fa.renouncedInWorld ? (
                  // The real July spent this hold — nothing to restore.
                  <Term k="committed_salary">
                    <span className="w-[68px] shrink-0 text-center text-[9px] font-semibold uppercase tracking-[0.05em] text-[var(--muted)]" title="Renounced in the real offseason — the team spent this room">
                      renounced
                    </span>
                  </Term>
                ) : (
                  <button
                    onClick={() => toggleRenounce(fa.playerId, fa.playerName, teamId)}
                    className={`w-[68px] shrink-0 rounded-[4px] border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.05em] ${fa.renounced ? "border-[var(--tier-below_cap)] text-[var(--tier-below_cap)] hover:bg-[color-mix(in_srgb,var(--tier-below_cap)_10%,transparent)]" : "border-[var(--border)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"}`}
                  >
                    {fa.renounced ? "Restore" : "Renounce"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {deadRows.length > 0 && (
        <div className="border-t border-[var(--border)] px-4 py-2.5">
          <div className="mb-1 flex items-center justify-between">
            <Term k="dead_money" underline className="label">Dead money</Term>
            <span className="tabular text-[10px] font-semibold text-[var(--muted)]">
              {fmtM(deadRows.reduce((sum, c) => sum + currentSalary(c), 0))} on the books
            </span>
          </div>
          {deadRows.map((c) => (
            <div key={c.playerId} className="flex items-center justify-between py-[3px] text-xs text-[var(--muted)]">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate italic">{c.playerName}</span>
                {unsigned.has(c.playerId) && (
                  <button onClick={() => onWhoCanSign(c.playerId)} className="shrink-0 text-[11px] font-semibold text-[var(--accent-ink)] underline underline-offset-2">
                    Who can sign him?
                  </button>
                )}
              </span>
              <span className="tabular shrink-0">{fmtM(currentSalary(c))}</span>
            </div>
          ))}
        </div>
      )}

      {others.length > 0 && (
        <div className="border-t border-[var(--border)] px-4 py-2.5 pb-3">
          <div className="mb-1.5"><Term k="picks" underline className="label">Draft picks owned</Term></div>
          <div className="flex flex-wrap gap-1">
            {picks.map((p) => {
              const mv = pickSel[p.id];
              const out = !!mv;
              return (
                <span key={p.id} className="inline-flex items-center">
                  <button
                    onClick={() => onTogglePick(p.id, teamId)}
                    title={`est. trade value ${pickValue(p.year, p.round, p.origin)} — origin ${teamMeta(p.origin).name}`}
                    className="tabular rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium"
                    style={out
                      ? { borderColor: "var(--tier-second_apron)", color: "var(--tier-second_apron)", background: "color-mix(in srgb, var(--tier-second_apron) 9%, transparent)" }
                      : { borderColor: "var(--border)", color: p.origin === teamId ? "var(--muted)" : "var(--accent-ink)", background: "var(--panel)" }}
                  >
                    {p.label}{out && others.length <= 1 ? ` → ${mv.to}` : ""}
                  </button>
                  {out && others.length > 1 && (
                    <select
                      value={mv.to}
                      onChange={(e) => onPickDest(p.id, e.target.value)}
                      className="ml-0.5 rounded-[4px] border border-[var(--tier-second_apron)] bg-[var(--panel)] py-0.5 text-[10px] font-semibold text-[var(--tier-second_apron)]"
                      title="Send this pick to…"
                    >
                      {[...others].sort(byNickname).map((t) => <option key={t} value={t}>→ {t}</option>)}
                    </select>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// True if this FA is the team's own free agent whose hold is still counted
// (i.e. not renounced) — the case where Bird rights apply.
const isOwnKept = (fa: FreeAgent, team: string) =>
  fa.priorTeam === team && !fa.renounced;

/** Whether a free agent can be signed-and-traded right now. His old team has
 * to still hold the rights it would re-sign him with (renouncing him gave
 * them up), and the contract has to be entered into before the first day of
 * the Regular Season (Art. VII §8(e)(1)(v)). The holds row and the signing sheet each decided this
 * for themselves: the sheet skipped the renounce test and offered a renounced
 * player his Bird ceiling, and neither knew what month it was. */
const canSignAndTrade = (fa: FreeAgent) =>
  !IN_SEASON &&
  !fa.renounced &&
  !fa.renouncedInWorld &&
  (fa.birdStatus === "bird" || fa.birdStatus === "early_bird" || fa.birdStatus === "non_bird");

function SignDrawer({ team, initialId, initialSt, lg, onClose, onStageSt }: { team: string; initialId?: string; initialSt?: boolean; lg: LG; onClose: () => void; onStageSt: (st: StStage) => void }) {
  const committed = lg.teamSalary(team);
  const holds = lg.teamHolds(team);
  const fas = lg.freeAgents();
  const [q, setQ] = useState("");
  const [sortBy, setSortBy] = useState<"fit" | "impact" | "salary" | "name">("fit");
  const [posFilter, setPosFilter] = useState<string>("");
  const [affordableOnly, setAffordableOnly] = useState(false);
  // The selected free agent, by id. Holding the object kept a copy from the
  // render he was clicked in: renounce him behind the open drawer and the copy
  // still said he had his hold, which the editor then subtracted a second time.
  const [selectedId, setSelectedId] = useState<string | null>(initialId ?? null);
  const selected = selectedId ? fas.find((f) => f.playerId === selectedId) ?? null : null;
  const setSelected = (fa: FreeAgent | null) => setSelectedId(fa?.playerId ?? null);
  // "Open in sign-and-trade mode" belongs to the player the drawer was opened
  // for. It used to ride along to whoever was picked next.
  const stFor = initialSt ? initialId : undefined;
  // Signing base = committed + kept holds; re-signing your own FA converts HIS
  // hold to salary, so it drops out of the base for that player.
  const signBaseFor = (fa: FreeAgent) =>
    committed + holds - (isOwnKept(fa, team) ? fa.hold : 0);

  const byId = useMemo(() => new Map(lg.contracts.map((c) => [c.playerId, c] as const)), [lg]);
  const rows = useMemo(() => {
    // A hard cap already triggered (this session, or by the team's real July
    // moves) binds EVERY later signing — even a Bird re-sign or a minimum,
    // which carry no hard cap of their own. validateSigning only tests each
    // mechanism's own hard cap, not the team's already-binding one, so fold it
    // in here exactly as the signing panel does — otherwise the list marks
    // signings legal/affordable that the panel then blocks. hardCapOf is
    // Infinity when the team has no cap, so uncapped teams are unaffected.
    const hc = lg.hardCapOf(team);
    // And so does a full roster: with fifteen standard contracts in season
    // nobody is signable until someone is waived, whatever the money says.
    const rosterFull = lg.roster(team).length >= rosterLimitOn();
    const apron = lg.capSheet(team).apronSalary;
    return fas.map((fa) => {
      const isOwn = isOwnKept(fa, team);
      const v = validateSigning(signBaseFor(fa), fa.lastSalary, C, { isOwnFreeAgent: isOwn, yearsOfService: fa.yearsOfService, priorSalary: fa.lastSalary, birdStatus: isOwn ? fa.birdStatus : undefined, apronSalary: committed, roomTeam: feedStateOf(team).roomTeam, ...exceptionClock(lg.moves, team) });
      // Released this season from more than the mid-level, or let go by this
      // team or one it traded him to: the bars that aren't about the money.
      const bars = signingBars(fa, team, apron + fa.lastSalary, lg.moves);
      const legal = v.legal && committed + fa.lastSalary <= hc + 1 && !rosterFull && !bars.length;
      const maxOffer = Math.min(v.maxOffer, Math.max(0, hc - committed), isRowDSigning(fa) ? Math.max(0, C.firstApron - apron) : Infinity);
      // What the smallest deal he can sign today would count: a minimum, by
      // the days left.
      const least = C.minimumSalaries[Math.min(10, Math.max(0, Math.floor(fa.yearsOfService)))]!;
      const barred = bars.some((b) => !b.payroll) || (isRowDSigning(fa) && maxOffer < boardFirstYear(fa.playerId, least, 1, "minimum", signableFrom(fa)).booked);
      const minimumOnly = isRowDSigning(fa) && !barred && maxOffer < least;
      return { fa, v, legal, barred, minimumOnly, maxOffer, isOwn, pos: positionOf(fa.playerId), impact: faImpact(fa, byId), age: ageOf(fa.playerId) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fas, team, committed, holds, byId, lg.moves]);
  const rowOf = (id: string) => rows.find((r) => r.fa.playerId === id);
  const suggestions = useMemo(() => {
    const legal = new Map(rows.map((r) => [r.fa.playerId, r.legal] as const));
    return suggestSignings(team, lg.contracts, fas, (fa) => !!legal.get(fa.playerId), 4);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, team, fas]);

  const visible = rows
    .filter((r) => !q || r.fa.playerName.toLowerCase().includes(q.toLowerCase()))
    .filter((r) => !posFilter || r.pos === posFilter)
    .filter((r) => !affordableOnly || r.legal)
    .sort((a, b) => {
      if (sortBy === "impact") return b.impact - a.impact;
      if (sortBy === "salary") return b.fa.lastSalary - a.fa.lastSalary;
      if (sortBy === "name") return a.fa.playerName.localeCompare(b.fa.playerName);
      return Number(b.legal) - Number(a.legal) || b.impact - a.impact; // fit: signable first, then impact
    });

  const FaRow = (r: (typeof rows)[number], reason?: string) => {
    const { fa, v, legal, barred, minimumOnly, maxOffer, isOwn, pos, age } = r;
    const color = mechColor(legal && v.mechanism ? v.mechanism.id : null);
    const label = legal ? v.mechanism!.label : barred ? "can't sign" : minimumOnly ? "minimum only" : `max ${fmtM(maxOffer)}`;
    return (
      <button key={fa.playerId + (reason ? "-s" : "")} onClick={() => setSelected(fa)} className="mb-1 flex w-full items-center justify-between gap-2 rounded-md bg-[var(--panel-2)] px-2.5 py-2 text-left text-sm hover:brightness-125" title="Set the salary and term">
        <span className="flex min-w-0 items-center gap-1.5">
          <ImpactPill c={byId.get(fa.playerId)} />
          {pos && <PosBadge playerId={fa.playerId} />}
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-1.5">
              <span className="truncate">{fa.playerName}</span>
              {isOwn && <Term k={fa.birdStatus === "early_bird" || fa.birdStatus === "non_bird" ? fa.birdStatus : "bird"}><span className="text-[9px] font-bold text-[var(--tier-below_cap)]">OWN·{BIRD_LABEL[fa.birdStatus] ?? "BIRD"}</span></Term>}
              {fa.faType === "RFA" && <Term k="rfa"><span className="text-[9px] font-bold text-[var(--tier-taxpayer)]">RFA</span></Term>}
            </span>
            <span className="tabular text-[10px] text-[var(--muted)]">{age}y · {fa.terminated ? "was paid" : "asking"} {fmtM(fa.lastSalary)}{reason ? ` · ${reason}` : ""}</span>
          </span>
        </span>
        <span className="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold" style={{ color, borderColor: color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}>
          {label}
        </span>
      </button>
    );
  };

  const chip = (val: string, txt: string) => (
    <button key={val || "all"} onClick={() => setPosFilter(val)} className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${posFilter === val ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--panel-2)] text-[var(--muted)] hover:text-[var(--text)]"}`}>{txt}</button>
  );

  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[-8px_0_24px_rgba(33,29,19,0.08)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] p-4">
        <div className="flex items-center gap-2">
          <TeamLogo id={team} size={24} />
          <div className="text-sm font-semibold">Sign a free agent — {teamMeta(team).name}</div>
        </div>
        <button onClick={onClose} className="text-[var(--muted)] hover:text-[var(--text)]">✕</button>
      </div>

      {selected ? (
        <SignEditor
          key={selected.playerId}
          initialSt={stFor === selected.playerId}
          onStageSt={onStageSt}
          fa={selected}
          team={team}
          committed={committed}
          holds={holds}
          lg={lg}
          onBack={() => setSelected(null)}
          onDone={onClose}
        />
      ) : (
        <>
          {lg.roster(team).length >= rosterLimitOn() && (
            <div className="border-b border-[var(--border)] px-3 py-2 text-xs font-semibold text-[var(--tier-second_apron)]">
              {IN_SEASON
                ? `${teamMeta(team).name} have ${lg.roster(team).length} standard contracts, the in-season limit. Waive a player to open a spot.`
                : `${teamMeta(team).name} are at the ${rosterLimitOn()}-player offseason limit.`}
            </div>
          )}
          <div className="space-y-2 border-b border-[var(--border)] px-3 py-2.5">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search free agents…" className="w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-sm" />
            <div className="flex flex-wrap items-center gap-1.5">
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="rounded border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-1 text-[11px] font-semibold" title="Sort free agents">
                <option value="fit">Sort: Best fit</option>
                <option value="impact">Sort: Impact</option>
                <option value="salary">Sort: Asking $</option>
                <option value="name">Sort: Name</option>
              </select>
              <span className="flex items-center gap-1">{chip("", "All")}{SIGN_POSITIONS.map((p) => chip(p, p))}</span>
              <label className="ml-auto flex cursor-pointer items-center gap-1 text-[10px] font-semibold text-[var(--muted)]">
                <input type="checkbox" checked={affordableOnly} onChange={(e) => setAffordableOnly(e.target.checked)} className="accent-[var(--accent-ink)]" />
                Can sign
              </label>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
            {suggestions.length > 0 && !q && !posFilter && !affordableOnly && (
              <div className="mb-3">
                <div className="label mb-1 !text-[9.5px]">Suggested for {teamMeta(team).name} <span className="font-normal text-[var(--muted)]">· fills a need, signable now</span></div>
                {suggestions.map((s) => { const r = rowOf(s.fa.playerId); return r ? FaRow(r, s.reason) : null; })}
              </div>
            )}
            {(suggestions.length > 0 && !q && !posFilter && !affordableOnly) && <div className="label mb-1 !text-[9.5px]">All free agents</div>}
            {visible.length === 0 && (
              <div className="px-3 py-8 text-center text-xs leading-relaxed text-[var(--muted)]">
                No free agent matches. Try clearing the filters.
              </div>
            )}
            {visible.map((r) => FaRow(r))}
          </div>
        </>
      )}
    </div>
  );
}

const YEAR_STR = C.leagueYear;
const YEAR0 = Number(String(C.leagueYear).slice(0, 4));
const seasonLabel = (k: number) =>
  `${YEAR0 + k}-${String((YEAR0 + 1 + k) % 100).padStart(2, "0")}`;
const round100k = (n: number) => Math.round(n / 100_000) * 100_000;

/** Salary + term editor for one free agent, with live CBA validation. */
function SignEditor({
  fa,
  team,
  committed,
  holds,
  lg,
  onBack,
  onDone,
  onStageSt,
  initialSt,
}: {
  fa: FreeAgent;
  team: string;
  committed: number;
  holds: number;
  lg: LG;
  onBack: () => void;
  onDone: () => void;
  onStageSt: (st: StStage) => void;
  /** Open straight into sign-and-trade mode (the holds-row S&T button). */
  initialSt?: boolean;
}) {
  // Bird rights apply only to your own FA whose hold you've kept. Re-signing him
  // converts HIS hold to salary, so it drops out of the signing base.
  const isOwn = isOwnKept(fa, team);
  const base = committed + holds - (isOwn ? fa.hold : 0);
  // Apron status is signed salary ONLY — kept holds consume cap room but never
  // make a team a tax/apron team (Art. VII §2 excludes Free Agent Amounts) —
  // plus the CBA's add-backs: unlikely bonuses and the 0/1-YOS minimum, which
  // the engine's cap sheet carries. Denver's $218.1M sheet is $224.8M against
  // the aprons, and that is the number a hard cap is tested against.
  const apronBase = lg.capSheet(team).apronSalary;
  const opts = {
    isOwnFreeAgent: isOwn,
    yearsOfService: fa.yearsOfService,
    priorSalary: fa.lastSalary,
    birdStatus: isOwn ? fa.birdStatus : undefined,
    apronSalary: apronBase,
    roomTeam: feedStateOf(team).roomTeam,
    ...exceptionClock(lg.moves, team),
  };
  // A player released from above the mid-level can be paid only what keeps the
  // team under the first apron, which rules the taxpayer mid-level out: the
  // 76ers' sheet for Draymond Green opened on it, and read Blocked, when they
  // could have signed him for the minimum.
  const reachCap = Math.min(lg.hardCapOf(team), isRowDSigning(fa) ? C.firstApron : Infinity);
  const reach = (m: Parameters<typeof mechanismReach>[0]) => mechanismReach(m, apronBase, reachCap);
  const ceilingRaw = Math.min(
    validateSigning(base, fa.lastSalary, C, opts).maxOffer,
    isRowDSigning(fa) ? Math.max(0, ...spendingPower(base, C, opts).mechanisms.filter((m) => m.id !== "minimum").map(reach)) : Infinity,
  );
  const minYos = Math.min(Math.max(Math.floor(fa.yearsOfService), 0), 10);
  const floor = C.minimumSalaries[minYos] ?? C.minimumSalaries[10] ?? 1_000_000;
  // Exact bounds — the minimum/max aren't round numbers, so rounding them would
  // push past the true limit and read as illegal. The slider just steps by 100k.
  // A restricted FA with 1-2 years of service is a Gilbert Arenas case: the
  // offer sheet's first year is capped at the Non-Taxpayer MLE.
  const isArenasRfa = fa.faType === "RFA" && !isOwn && fa.yearsOfService <= 2;
  const ceiling = isArenasRfa
    ? Math.min(Math.max(ceilingRaw, floor), Math.max(C.nonTaxpayerMLE, floor))
    : Math.max(ceilingRaw, floor);
  // Only a FULL Bird re-signing can go 5 years; Early-Bird, Non-Bird, and every
  // outside/exception signing max out at 4.
  const maxYears = isOwn && fa.birdStatus === "bird" ? 5 : 4;

  // Preset amounts for each mechanism the team can actually use (cap space,
  // MLEs, BAE, Bird), plus Min and Max — each clamped to what's legal here.
  const presets = (() => {
    const out: { label: string; amt: number }[] = [{ label: "Min", amt: floor }];
    for (const m of spendingPower(base, C, opts).mechanisms) {
      if (m.id === "minimum" || (m.id === "tpmle" && reach(m) <= 0)) continue;
      const amt = Math.max(floor, Math.min(ceiling, reach(m)));
      out.push({ label: MECH_SHORT[m.id] ?? m.label, amt });
    }
    out.push({ label: "Max", amt: ceiling });
    const seen = new Set<number>();
    return out
      .map((p) => ({ ...p, amt: Math.round(p.amt) }))
      .filter((p) => {
        const k = Math.round(p.amt / 100_000);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => a.amt - b.amt);
  })();

  const initialSalary = Math.max(floor, Math.min(round100k(fa.lastSalary), ceiling));
  const [salary, setSalary] = useState<number>(initialSalary);
  // A vet-minimum signing defaults to a ONE-year term: it's the common veteran-
  // minimum structure AND the only term that earns the 2-YOS cap reimbursement
  // (§3(f)), so the default reflects the discount instead of hiding it behind a
  // multi-year term. Non-minimum signings still default to three years.
  const [years, setYears] = useState<number>(
    deemedMinSalary(fa.playerId, initialSalary, 1) !== initialSalary ? 1 : Math.min(3, maxYears),
  );

  const v = validateSigning(base, salary, C, opts);
  // Each exception caps contract length (Art. VII): the Room MLE at 3, the Taxpayer MLE,
  // the Bi-Annual and the minimum at 2, etc. Don't let the term picker offer
  // more years than the mechanism actually covering this salary allows, and
  // pull the selected term down if a salary change swaps to a shorter-max tool.
  const mechMaxYears = Math.min(maxYears, v.mechanism?.maxSeasons ?? maxYears);
  useEffect(() => {
    setYears((y) => Math.min(y, mechMaxYears));
  }, [mechMaxYears]);
  // 8% raises only for a Bird / Early-Bird own-FA re-sign; Non-Bird and every
  // exception/cap-room signing get 5%.
  const raise = isOwn && (fa.birdStatus === "bird" || fa.birdStatus === "early_bird") ? 0.08 : 0.05;
  // What this season costs: the §3(f) figure for a one-year vet minimum, and a
  // day-by-day share for a minimum signed in season. One function, shared with
  // the reducer, so the preview is the number that books.
  const signsOn = signableFrom(fa);
  const first = boardFirstYear(fa.playerId, salary, years, v.mechanism?.id, signsOn);
  const rows = Array.from({ length: years }, (_, k) => (k === 0 ? first.paid : Math.round(salary * (1 + raise * k))));
  const total = rows.reduce((a, b) => a + b, 0);
  // A 3+ YOS vet on a ONE-year minimum counts at the 2-YOS minimum (Art. VII
  // §3(f)) — the booked charge diverges from the paycheck.
  const deemedSalary =
    years === 1 ? deemedMinSalary(fa.playerId, salary, 1, v.mechanism?.id ?? "unspecified") : salary;
  const bookedSalary = first.booked;
  const isDeemedMin = deemedSalary !== salary;
  // A 3+ YOS vet minimum that would deem at one year but is signed for MORE than
  // one — the reimbursement doesn't apply, so it counts in full. Flag it so the
  // missing discount isn't a surprise (the common point of confusion).
  const isMultiYearVetMin =
    years > 1 && deemedMinSalary(fa.playerId, salary, 1, v.mechanism?.id ?? "unspecified") !== salary;
  // Post-signing cap charge = base (committed + other kept holds) + new salary.
  const afterCharge = base + bookedSalary;
  // Post-signing APRON salary — the number tiers and hard caps actually test.
  const apronAfter = apronBase + bookedSalary;
  const afterTier = classifyTier(apronAfter, C);
  // A hard cap triggered earlier this session binds every later move — even a
  // Bird re-sign or a minimum. Hard caps test apron salary, holds excluded.
  const hardCap = lg.hardCapOf(team);
  const exceedsHardCap = apronAfter > hardCap + 1;
  // Roster limit: 21 in the offseason (hard) with 15 due by opening night
  // (warn); 15 once the season is on (hard). Asked of the calendar: the
  // offseason's 21 was still the limit in November.
  const rosterCount = lg.roster(team).length;
  const rosterLimit = rosterLimitOn();
  const rosterFull = rosterCount >= rosterLimit;
  // Row D: he was released this season from a contract paying more than the
  // mid-level. A team over the first apron can't sign him, nor can one that
  // has used its taxpayer mid-level, and a team that does is capped at the
  // first apron for the rest of the season. `signingBars` also holds the teams
  // that traded him away, bought him out or stretched him.
  const rowD = isRowDSigning(fa);
  const bars = signingBars(fa, team, apronAfter, lg.moves);
  const legalSign = v.legal && !exceedsHardCap && !rosterFull && !bars.length;
  // The panel says "Legal" for a way to pay him. A bar on the player isn't
  // about the pay, so it has to turn the panel too.
  const payable = v.legal && !bars.length;

  // Sign-and-trade — staged onto the BOARD. The drawer only sets the
  // re-sign terms; the deal itself (destination, return package, picks,
  // extra teams) is built on the board like any trade, judged by the same
  // docket with the S&T rules layered in.
  // Any veteran free agent can be signed-and-traded (CBA Art. VII §8(e)) — not
  // only Bird/Early-Bird. A Non-Bird re-sign (up to 120% of prior) is a valid
  // S&T leg; the engine handles the 5% raises and the ceiling already.
  const stAllowed = canSignAndTrade(fa);
  // What the GM asked for; the mode itself only holds while the offer is one
  // he can take, so renouncing him behind the open sheet drops it.
  const [stWanted, setStMode] = useState(!!initialSt);
  const stMode = stWanted && stAllowed;
  useEffect(() => {
    if (initialSt && stAllowed) setYears((y) => Math.max(3, y));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const canOfferSt = stAllowed && (isOwn || !v.legal);
  // The S&T salary is bounded by what the SENDER could re-sign him for with
  // his actual rights — the re-sign leg happens on the old team's books.
  const sendCommitted = lg.teamSalary(fa.priorTeam);
  const sendHolds = Math.max(0, lg.teamHolds(fa.priorTeam) - (isOwnKept(fa, fa.priorTeam) ? fa.hold : 0));
  const stCeiling = Math.max(
    floor,
    validateSigning(sendCommitted + sendHolds, fa.lastSalary, C, {
      isOwnFreeAgent: true,
      yearsOfService: fa.yearsOfService,
      priorSalary: fa.lastSalary,
      birdStatus: fa.birdStatus,
      apronSalary: lg.capSheet(fa.priorTeam).apronSalary,
      roomTeam: feedStateOf(fa.priorTeam).roomTeam,
      ...exceptionClock(lg.moves, fa.priorTeam),
    }).maxOffer,
  );
  // Base-year compensation (Art. VII §8(d)): an over-cap re-sign at a >20%
  // raise makes him a base-year player for the trade leg.
  const stByc =
    (fa.birdStatus === "bird" || fa.birdStatus === "early_bird") &&
    salary > fa.lastSalary * 1.2 &&
    sendCommitted + salary > C.salaryCap;
  const stSalaryOk = salary <= stCeiling + 1;
  const stageSt = () => {
    if (!stSalaryOk) return;
    onStageSt({
      playerId: fa.playerId,
      playerName: fa.playerName,
      fromTeam: fa.priorTeam,
      salary,
      years: Math.max(3, years),
      birdStatus: fa.birdStatus === "none" ? undefined : fa.birdStatus,
      priorSalary: fa.lastSalary,
      hold: fa.hold,
      byc: stByc,
      ceiling: stCeiling,
    });
  };

  const sign = () => {
    dispatchMove({
      kind: "sign",
      label: `Sign: ${fa.playerName} → ${team} (${fmtM(salary)}${years > 1 ? ` × ${years}y` : ""})`,
      playerId: fa.playerId,
      playerName: fa.playerName,
      teamId: team,
      salary,
      years,
      mechanism: v.mechanism?.id,
      ...(rowD ? { rowD: true } : {}),
      ...(signsOn > SIM_DATE ? { on: signsOn } : {}),
    });
    heatCultureEgg(team, v.mechanism?.id);
    onDone();
  };
  // Restricted FA: the original team may MATCH the offer sheet — the player
  // stays with them at these exact terms (and is trade-frozen).
  const matchOfferSheet = () => {
    dispatchMove({
      kind: "sign",
      label: `Matched offer sheet: ${fa.playerName} stays ${fa.priorTeam} (${fmtM(salary)}${years > 1 ? ` × ${years}y` : ""})`,
      playerId: fa.playerId,
      playerName: fa.playerName,
      teamId: fa.priorTeam,
      salary,
      years,
      mechanism: "bird", // matching uses the incumbent's rights, regardless of cap
      // Art. XI §5(j): for a year he must consent to any trade and can't go
      // to the team whose sheet was matched. The reducer reads this for that,
      // and to keep the sheet's 5% raises rather than Bird's 8%.
      matchedSheetFrom: team,
    });
    onDone();
  };

  const mColor = mechColor(v.mechanism ? v.mechanism.id : null);

  return (
    <div className="flex flex-1 flex-col overflow-y-auto p-4">
      <button onClick={onBack} className="mb-3 self-start text-xs text-[var(--muted)] hover:text-[var(--text)]">← All free agents</button>

      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className="text-base font-semibold">{fa.playerName}</span>
        {isOwn && (
          <Term k={fa.birdStatus === "early_bird" || fa.birdStatus === "non_bird" ? fa.birdStatus : "bird"}>
            <span className="rounded bg-[color-mix(in_srgb,var(--tier-below_cap)_20%,transparent)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--tier-below_cap)]">OWN · {BIRD_LABEL[fa.birdStatus]}</span>
          </Term>
        )}
        {fa.faType === "RFA" && (
          <Term k="rfa">
            <span className="rounded bg-[color-mix(in_srgb,var(--tier-taxpayer)_20%,transparent)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--tier-taxpayer)]">RFA</span>
          </Term>
        )}
      </div>
      <div className="mb-4 text-xs text-[var(--muted)]">
        <Term k="yos" underline extra={`${fa.playerName}: ${fa.yearsOfService} years of service.`}>{fa.yearsOfService} yrs service</Term>
        {" "}· last salary {fmtM(fa.lastSalary)} · {fa.priorTeam === team ? BIRD_LABEL[fa.birdStatus].toLowerCase() : `from ${teamMeta(fa.priorTeam).name}`}
      </div>

      {/* Salary picker */}
      <label className="mb-1 flex items-baseline justify-between text-xs text-[var(--muted)]">
        <Term k="raises" underline>First-year salary</Term>
        <Term k="max_salary" underline extra={`the largest legal first-year offer here is ${fmtM(ceiling)}.`}>
          <span className="tabular text-[10px]">max {fmtM(ceiling)}</span>
        </Term>
      </label>
      <div className="mb-2 flex items-center gap-2">
        <span className="text-[var(--muted)]">$</span>
        <input
          type="number"
          value={Math.round(salary)}
          step={100_000}
          min={floor}
          onChange={(e) => setSalary(Number(e.target.value) || 0)}
          className="tabular w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-sm"
        />
      </div>
      <input
        type="range"
        min={floor}
        max={Math.max(ceiling, floor + 100_000)}
        step={100_000}
        value={Math.min(Math.max(salary, floor), ceiling)}
        onChange={(e) => setSalary(Number(e.target.value))}
        className="mb-1 w-full accent-[var(--accent)]"
      />
      <div className="mb-4 flex flex-wrap gap-1">
        {presets.map((p) => {
          const active = Math.round(salary / 100_000) === Math.round(p.amt / 100_000);
          return (
            <button
              key={p.label}
              onClick={() => setSalary(p.amt)}
              className={`rounded border px-2 py-0.5 text-[10px] hover:brightness-150 ${active ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"}`}
            >
              {p.label} {fmtM(p.amt)}
            </button>
          );
        })}
      </div>

      {/* Term picker */}
      <label className="mb-1 block text-xs text-[var(--muted)]">Contract length</label>
      <div className="mb-4 flex gap-1">
        {Array.from({ length: mechMaxYears }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            onClick={() => setYears(n)}
            className={`flex-1 rounded-md border px-2 py-1.5 text-xs font-semibold ${years === n ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border)] text-[var(--muted)] hover:brightness-150"}`}
          >
            {n}yr
          </button>
        ))}
      </div>

      {/* Year-by-year breakdown */}
      <div className="mb-4 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2 text-xs">
        {rows.map((s, k) => (
          <div key={k} className="flex justify-between py-0.5">
            <span className="text-[var(--muted)]">{seasonLabel(k)}</span>
            <span className="tabular">{fmtFull(s)}</span>
          </div>
        ))}
        <div className="mt-1 flex justify-between border-t border-[var(--border)] pt-1 font-semibold">
          <span>Total ({years}yr)</span>
          <span className="tabular">{fmtFull(total)}</span>
        </div>
      </div>

      {/* Live legality readout */}
      <div className="mb-4 rounded-md border p-3 text-xs" style={{ borderColor: payable ? "var(--tier-below_cap)" : "var(--tier-second_apron)", background: `color-mix(in srgb, ${payable ? "var(--tier-below_cap)" : "var(--tier-second_apron)"} 8%, transparent)` }}>
        <div className="mb-1 flex items-center justify-between">
          {payable ? (
            <Term k={v.mechanism!.id} underline>
              <span className="font-semibold" style={{ color: "var(--tier-below_cap)" }}>
                Legal — {v.mechanism!.label}
              </span>
            </Term>
          ) : (
            <span className="font-semibold" style={{ color: "var(--tier-second_apron)" }}>Blocked</span>
          )}
          {payable && Math.floor(ceiling) - 50_000 > floor && Math.round(salary) >= Math.floor(ceiling) - 50_000 && (
            <Term k="max_salary" extra={`${fa.playerName}'s ceiling here is ${fmtM(ceiling)}.`}>
              <span className="rounded-full border border-[var(--accent)] px-2 py-0.5 text-[9px] font-bold text-[var(--accent-ink)]">THE MAX</span>
            </Term>
          )}
          {payable && v.hardCap && (
            <Term k="hard_cap" extra={`this signing hard-caps ${teamMeta(team).name} at the ${v.hardCap === "first_apron" ? "first" : "second"} apron for the season.`}>
              <span className="rounded-full px-2 py-0.5 text-[9px] font-bold" style={{ color: mColor, border: `1px solid ${mColor}` }}>
                hard-caps at {v.hardCap === "first_apron" ? "1st apron" : "2nd apron"}
              </span>
            </Term>
          )}
        </div>
        {bars.map((b) => (
          <div key={b.cite} className="mb-1 font-semibold leading-snug text-[var(--tier-second_apron)]">
            {b.text}{" "}
            <Link href={`/rules#${b.rule}`} className="text-[var(--accent-ink)] hover:underline">
              {b.cite} →
            </Link>
          </div>
        ))}
        {(payable || !v.legal) && (
          <div className="text-[var(--muted)]">
            {/* A minimum signed in season pays for the days left, so the
                full-season figure would disagree with the table above it. */}
            {payable && first.days != null ? `Signs for the minimum, ${fmtM(first.paid)} for the rest of this season.` : v.reason}
          </div>
        )}
        <div className="mt-1 text-[var(--muted)]">
          Team after: <span className="tabular text-[var(--text)]">{fmtM(afterCharge)}</span> ·{" "}
          <Term k={afterTier} underline>{afterTier.replace("_", " ")}</Term>
          {afterCharge !== apronAfter && (
            <>
              {" "}· apron <span className="tabular text-[var(--text)]">{fmtM(apronAfter)}</span>{" "}
              <span className="text-[10px]">(FA holds count on the cap &amp; tax line, not the apron — the tier and any hard cap test the apron number)</span>
            </>
          )}
        </div>
        {payable && (() => {
          const id = v.mechanism!.id;
          const text =
            v.hardCap === "first_apron"
              ? `Heads up: signing with the ${v.mechanism!.label} hard-caps ${teamMeta(team).name} at the first apron (${fmtM(C.firstApron)}) for the rest of the season — you won't be able to cross it in any move.`
              : v.hardCap === "second_apron"
                ? `Heads up: using the Taxpayer MLE hard-caps ${teamMeta(team).name} at the second apron (${fmtM(C.secondApron)}) for the rest of the season.`
                : id === "cap_room"
                  ? `Heads up: spending cap room makes ${teamMeta(team).name} a room team — it forfeits the Non-Tax MLE and Bi-Annual Exception for the year (only the Room MLE remains).`
                  : (id === "room_mle" || id === "minimum") && !rowD // signing him is what caps the team; that note is below
                    ? `No apron consequence — the ${v.mechanism!.label} is one of the few tools that triggers no hard cap.`
                    : null;
          return text ? (
            <div
              className="mt-2 rounded-md border px-2.5 py-1.5 text-[11.5px] leading-snug"
              style={{ borderColor: `${v.hardCap ? "var(--tier-second_apron)" : "var(--border-strong)"}`, background: v.hardCap ? "color-mix(in srgb, var(--tier-second_apron) 8%, transparent)" : "var(--panel-2)" }}
            >
              {v.hardCap && <span className="mr-1 font-bold text-[var(--tier-second_apron)]">⚠</span>}
              {text}
            </div>
          ) : null;
        })()}
        {isDeemedMin && (
          <div className="mt-1 text-[var(--tier-below_cap)]">
            One-year vet minimum: he&rsquo;s paid {first.days != null ? `at a rate of ${fmtM(salary)} a season` : fmtM(salary)}, but with 3+ years of
            service he counts only <span className="tabular">{fmtM(deemedSalary)}</span> against the cap, tax,
            and aprons — the league reimburses the difference (Art. VII §3(f)).
          </div>
        )}
        {first.days != null && (
          <div className="mt-1 text-[var(--tier-below_cap)]">
            {signsOn > SIM_DATE ? `Signed ${shortDate(signsOn)}, once he clears waivers` : "Signed today"}, with {first.days} of the season&rsquo;s {SEASON_LENGTH} days left, a minimum contract pays by the
            day: <span className="tabular">{fmtFull(first.paid)}</span> this season
            {bookedSalary !== first.paid && (
              <>
                , and <span className="tabular">{fmtFull(bookedSalary)}</span> on the books
              </>
            )}{" "}
            (Art. I §1(kk)).
          </div>
        )}
        {isMultiYearVetMin && (
          <div className="mt-1 text-[var(--muted)]">
            Multi-year minimum — counts in full ({fmtM(salary)}); the 2-YOS reimbursement (Art. VII §3(f))
            applies only to one-year deals. Drop it to a 1-year term to get the reduced cap charge.
          </div>
        )}
        {exceedsHardCap && (
          <div className="mt-1 font-semibold text-[var(--tier-second_apron)]">
            {teamMeta(team).name} is hard-capped at the {hardCapOrdinal(hardCap)} apron ({fmtM(hardCap)}) {hardCapDetailFor(team, lg.hardCapOf(team))?.source === "real" ? `all season by a real move this offseason${hardCapDetailFor(team, lg.hardCapOf(team))?.label ? ` (${hardCapDetailFor(team, lg.hardCapOf(team))!.label})` : ""}` : "from a move you made this offseason"} — this would put their apron salary at {fmtM(apronAfter)}.
          </div>
        )}
        {rowD && fa.terminated && !bars.some((b) => b.rule !== "no-return") && (
          <div className="mt-1 text-[var(--tier-taxpayer)]">
            {teamMeta(fa.priorTeam).name} released {fa.playerName} on {shortDate(fa.terminated.on)} from a contract paying{" "}
            {fmtM(fa.terminated.salary)} this season, more than the {fmtM(C.nonTaxpayerMLE)} mid-level. Signing him caps{" "}
            {teamMeta(team).name} at the first apron, {fmtM(C.firstApron)}, for the rest of the season.{" "}
            <Link href="/rules#waived-player-signing" className="font-semibold text-[var(--accent-ink)] hover:underline">
              Art. VII §2(e)(4), row D →
            </Link>
          </div>
        )}
        {fa.faType === "RFA" && !isOwn && (
          <div className="mt-1 text-[var(--tier-taxpayer)]">
            Restricted FA — {teamMeta(fa.priorTeam).name} can match this offer sheet
            {isArenasRfa ? "; 1–2 yr Arenas cap applies (year 1 ≤ NT-MLE)" : ""}.
          </div>
        )}
        {feedStateOf(team).roomTeam && (
          <div className="mt-1 text-[var(--muted)]">
            Room team: {teamMeta(team).name} used cap space in July, so its Non-Tax MLE and Bi-Annual are dead for the year (Art. VII §6(n)(1)) — only the Room MLE and minimums remain, even well over the cap.
          </div>
        )}
        {rosterFull && (
          <div className="mt-1 font-semibold text-[var(--tier-second_apron)]">
            {IN_SEASON
              ? `Roster is full: ${rosterLimit} standard contracts is the in-season limit. Waive a player first.`
              : `Roster is at the ${rosterLimit}-player offseason limit.`}
          </div>
        )}
        {!rosterFull && !IN_SEASON && rosterCount >= ROSTER_LIMIT.season && (
          <div className="mt-1 text-[var(--tier-taxpayer)]">
            Roster at {rosterCount} — must be down to 15 (plus two-ways) by opening night.
          </div>
        )}
      </div>

      {/* Sign-and-trade: set the terms here, build the deal on the board */}
      {stMode && (
        <div className="mb-4 rounded-md border border-[var(--accent)] p-3 text-xs">
          <div className="mb-2 font-semibold text-[var(--accent)]">
            Sign &amp; trade {fa.playerName} away
            <span className="ml-2 font-normal text-[var(--muted)]">({Math.max(3, years)}yr — S&amp;T contracts must run 3+ seasons)</span>
          </div>
          {!stSalaryOk && (
            <div className="mb-2 font-semibold text-[var(--tier-second_apron)]">
              {teamMeta(fa.priorTeam).name} can re-sign him for at most {fmtM(stCeiling)} with his {BIRD_LABEL[fa.birdStatus] ?? "Bird"} rights — lower the salary.
            </div>
          )}
          {stByc && (
            <div className="mb-2 text-[var(--tier-taxpayer)]">
              Base-year comp (Art. VII §8(d)): over-cap re-sign at a &gt;20% raise — his outgoing value for {teamMeta(fa.priorTeam).name}&rsquo;s matching will be {fmtM(Math.max(salary * 0.5, Math.min(salary, fa.lastSalary)))}, not {fmtM(salary)}.
            </div>
          )}
          <div className="text-[var(--muted)]">
            Staging puts his new contract on {teamMeta(fa.priorTeam).name}&rsquo;s ledger at this rate and drops him onto the trade board with an S&amp;T tag. Build the deal there — any destination, return players, picks, extra teams — and the docket judges it as a sign-and-trade (acquirer hard-capped at the first apron, second-apron teams barred).
          </div>
        </div>
      )}

      <div className="flex gap-2">
        {stMode ? (
          <>
            <button onClick={() => setStMode(false)} className="rounded-md border border-[var(--border)] px-3 py-2.5 text-sm font-semibold text-[var(--muted)]">
              Cancel
            </button>
            <button
              onClick={stageSt}
              disabled={!stSalaryOk}
              className="flex-1 rounded-md bg-[var(--accent)] px-3 py-2.5 text-sm font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-30"
            >
              Stage on the board →
            </button>
          </>
        ) : (
          <>
            <button
              onClick={sign}
              disabled={!legalSign}
              className="flex-1 rounded-md bg-[var(--accent)] px-3 py-2.5 text-sm font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-30"
            >
              {fa.faType === "RFA" && !isOwn ? "Offer sheet — they decline" : `${first.days != null ? "Sign for the minimum" : `Sign ${fmtM(salary)}`}${years > 1 ? ` × ${years}yr` : ""}`}
            </button>
            {fa.faType === "RFA" && !isOwn && (
              <button
                onClick={matchOfferSheet}
                disabled={!legalSign}
                title={`${teamMeta(fa.priorTeam).name} match the offer sheet — ${fa.playerName} stays at these exact terms`}
                className="rounded-md border border-[var(--tier-taxpayer)] px-3 py-2.5 text-sm font-bold text-[var(--tier-taxpayer)] hover:bg-[var(--tier-taxpayer)] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
              >
                {fa.priorTeam} match
              </button>
            )}
            {canOfferSt && (
              <button onClick={() => { setStMode(true); setYears((y) => Math.max(3, y)); }} className="rounded-md border border-[var(--accent)] px-3 py-2.5 text-sm font-bold text-[var(--accent-ink)] hover:bg-[var(--accent)] hover:text-white">
                {isOwn ? "Sign & trade away" : "Sign & Trade"}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Extend a rostered player's contract (veteran extension — 140% rule). */
function ExtendDrawer({
  playerId,
  playerName,
  team,
  lg,
  onClose,
}: {
  playerId: string;
  playerName: string;
  team: string;
  lg: LG;
  onClose: () => void;
}) {
  const contract = lg.contracts.find((c) => c.playerId === playerId);
  const current = contract ? currentSalary(contract) : 0;
  const yos = experienceOf(playerId);
  // From the end of his contract, or from an option at the end of it that is
  // turned down as part of the deal. During the season only one that starts
  // next season can be signed (Art. VII §7(a)(1)), so at most one is open.
  const routes = contract ? extensionRoutes(contract, SIM_DATE, CALENDAR) : [];
  const [overOption, setOverOption] = useState(() => !routes[0]?.open && !!routes[1]?.open);
  const route = (overOption && routes[1]) || routes[0];
  const option = routes[1]?.overOption;
  const optionName = option && `${option.leagueYear} ${option.guarantee.replace("_", " ")}`;
  // The ceiling is measured from the last season the contract keeps, not the
  // current one: 140% of its salary.
  const remainingYears = route?.seasonsLeft ?? 0;
  const finalYearSalary = route?.finalSalary || current;
  const extMax = veteranExtensionMax(finalYearSalary, yos, C);
  const minYos = Math.min(Math.max(Math.floor(yos), 0), 10);
  const floor = C.minimumSalaries[minYos] ?? 1_000_000;
  const ceiling = Math.max(extMax, floor);
  const minExtYears = route?.minYears ?? 1;
  const maxExtYears = route?.maxYears ?? 1;
  const startYr = Number((route?.start ?? YEAR_STR).slice(0, 4));
  const extSeason = (k: number) => seasonFrom(startYr + k);
  const lastYear = seasonFrom(startYr - 1);
  const extOpen = !!route?.open;
  const windowRule = provision("extension-window");

  const [salary, setSalary] = useState<number>(
    Math.max(floor, Math.min(round100k(finalYearSalary), ceiling)),
  );
  const [wantYears, setYears] = useState<number>(3);
  const years = Math.max(minExtYears, Math.min(wantYears, maxExtYears));
  const clamped = Math.max(floor, Math.min(salary, ceiling));
  const rows = Array.from({ length: years }, (_, k) => Math.round(clamped * (1 + 0.08 * k)));
  const total = rows.reduce((a, b) => a + b, 0);
  // §8(f)(i): a freshly-extended player is trade-frozen for 6 months only if the
  // extension EXCEEDS extend-and-trade limits — 5+ covered seasons, or a first-
  // year salary above 120% of the final existing year (or of the estimated
  // average). Mirrors the reducer so the drawer warns before you commit.
  const etLimit = Math.max(finalYearSalary * 1.2, C.estimatedAverageSalary * 1.2);
  const extFreezes = remainingYears + years >= 5 || clamped > etLimit + 1;

  const doExtend = () => {
    if (!extOpen) return;
    dispatchMove({
      kind: "extend",
      label: `Extend: ${playerName} (${fmtM(clamped)} × ${years}y)`,
      playerId,
      playerName,
      salary: clamped,
      years,
      ...(route?.overOption ? { overOption: true } : {}),
    });
    onClose();
  };

  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[-8px_0_24px_rgba(33,29,19,0.08)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] p-4">
        <div className="flex items-center gap-2">
          <TeamLogo id={team} size={24} />
          <div className="text-sm font-semibold">Extend contract — {teamMeta(team).name}</div>
        </div>
        <button onClick={onClose} className="text-[var(--muted)] hover:text-[var(--text)]">✕</button>
      </div>
      <div className="flex flex-1 flex-col overflow-y-auto p-4">
        <div className="mb-1 text-base font-semibold">{playerName}</div>
        <div className="mb-4 text-xs text-[var(--muted)]">
          {yos} yrs service · current {fmtM(current)} · extension max {fmtM(ceiling)} (140% rule)
        </div>

        {option && routes.every((r) => r.open) && (
          <div className="mb-4 flex gap-1">
            {[false, true].map((over) => (
              <button
                key={String(over)}
                onClick={() => setOverOption(over)}
                className={`flex-1 rounded-md border px-2 py-1.5 text-xs font-semibold ${overOption === over ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border)] text-[var(--muted)] hover:brightness-150"}`}
              >
                {over ? "Turn the option down" : "Pick the option up"}
              </button>
            ))}
          </div>
        )}
        {option && extOpen && (
          <div className="mb-4 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-2 text-[12px] leading-relaxed text-[var(--muted)]">
            {route?.overOption
              ? `His ${optionName} (${fmtM(option.salary)}) is turned down as part of the deal, and the extension starts in that season. It has to cover at least two seasons (Art. VII §7(a)(2)(iii)).`
              : `His ${optionName} (${fmtM(option.salary)}) is picked up as part of the deal, and the extension starts the season after it.`}
          </div>
        )}

        <label className="mb-1 flex items-baseline justify-between text-xs text-[var(--muted)]">
          <span>New first-year salary</span>
          <span className="tabular text-[10px]">max {fmtM(ceiling)}</span>
        </label>
        <div className="mb-2 flex items-center gap-2">
          <span className="text-[var(--muted)]">$</span>
          <input
            type="number"
            value={Math.round(salary)}
            step={100_000}
            min={floor}
            onChange={(e) => setSalary(Number(e.target.value) || 0)}
            className="tabular w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-sm"
          />
        </div>
        <input
          type="range"
          min={floor}
          max={Math.max(ceiling, floor + 100_000)}
          step={100_000}
          value={clamped}
          onChange={(e) => setSalary(Number(e.target.value))}
          className="mb-4 w-full accent-[var(--accent)]"
        />

        <label className="mb-1 block text-xs text-[var(--muted)]">
          Extension length <span className="text-[var(--muted)]">· {remainingYears}yr left, max +{maxExtYears} (5yr total)</span>
        </label>
        <div className="mb-4 flex gap-1">
          {Array.from({ length: maxExtYears - minExtYears + 1 }, (_, i) => i + minExtYears).map((n) => (
            <button
              key={n}
              onClick={() => setYears(n)}
              className={`flex-1 rounded-md border px-2 py-1.5 text-xs font-semibold ${years === n ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border)] text-[var(--muted)] hover:brightness-150"}`}
            >
              +{n}yr
            </button>
          ))}
        </div>

        <div className="mb-4 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2 text-xs">
          {rows.map((s, k) => (
            <div key={k} className="flex justify-between py-0.5">
              <span className="text-[var(--muted)]">{extSeason(k)}</span>
              <span className="tabular">{fmtFull(s)}</span>
            </div>
          ))}
          <div className="mt-1 flex justify-between border-t border-[var(--border)] pt-1 font-semibold">
            <span>New money ({years}yr)</span>
            <span className="tabular">{fmtFull(total)}</span>
          </div>
        </div>

        {extFreezes && extOpen && (
          <div
            className="mb-4 rounded-md border px-2.5 py-1.5 text-[11.5px] leading-snug"
            style={{ borderColor: "var(--tier-second_apron)", background: "color-mix(in srgb, var(--tier-second_apron) 8%, transparent)" }}
          >
            <span className="mr-1 font-bold text-[var(--tier-second_apron)]">⚠</span>
            Heads up: this exceeds extend-and-trade limits (5+ total seasons or a first-year raise above 120%), so {playerName} can&apos;t be traded for 6 months (Art. VII §8(f)).
          </div>
        )}

        {!extOpen && (
          <div className="mb-4 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-2 text-[12px] leading-relaxed">
            <p className="font-semibold text-[var(--tier-second_apron)]">
              {playerName} can&apos;t be extended until the offseason.
            </p>
            <p className="mt-1 text-[var(--muted)]">
              His contract runs through {lastYear}, so an extension would start in {extSeason(0)}. One signed more than a
              year before that season&apos;s July 1 can only be signed between July 1 and the day before the regular season.
              In season, only a contract in its last season can be extended, or one whose next season is an option.
            </p>
            {windowRule && (
              <p className="mt-1.5">
                <span className="label mr-2 !text-[10px]">The rule</span>
                <Link href={`/rules#${windowRule.id}`} className="font-semibold text-[var(--accent-ink)] hover:underline">
                  2023 CBA {windowRule.cite} →
                </Link>
              </p>
            )}
          </div>
        )}
        <button
          onClick={doExtend}
          disabled={!extOpen}
          className="rounded-md bg-[var(--accent)] px-3 py-2.5 text-sm font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Extend · {fmtM(clamped)} × {years}yr
        </button>
      </div>
    </div>
  );
}

/** A mark beside a player some of whose salary this season could still be
 * lost: how much is guaranteed, what a waive or a trade on `day` counts, and
 * when all of it is his. */
function GuaranteeTag({ c, day }: { c: Contract; day: string }) {
  const y = c.years.find((x) => x.leagueYear === YEAR_STR);
  if (!y || !isOpenOn(c, y, day)) return null;
  const { open, straightYears } = computeWaive(c);
  const owed = straightYears.find((x) => x.leagueYear === YEAR_STR)?.salary ?? 0;
  return (
    <Term
      k="not_guaranteed"
      extra={`${c.playerName}: ${y.guaranteed ? `${fmtFull(y.guaranteed)} of his ${fmtFull(y.pays ?? y.salary)} is guaranteed` : `none of his ${fmtFull(y.pays ?? y.salary)} is guaranteed`}. Waived today, he is owed ${fmtFull(owed)}. Traded today, he counts for ${fmtFull(outgoingTradeSalary(c, C, day))} going out.${open ? ` After ${shortDate(open.lastDay)} it is all his.` : ""}`}
      className="shrink-0"
    >
      <span className="rounded-[3px] px-1 py-px text-[8.5px] font-bold tracking-[0.05em]" style={{ color: "var(--muted)", background: "color-mix(in srgb, var(--muted) 14%, transparent)" }}>
        {y.guaranteed ? "PARTLY GTD" : "NOT GTD"}
      </span>
    </Term>
  );
}

/** Let a player go: waive him, buy him out, or waive and stretch him (Art. VII
 * §7(d)). A choice he doesn't have isn't shown. A buyout opens on what players
 * usually give back, and the box and slider are behind "Change". computeWaive()
 * is the shared source of truth, so this preview is what applyMove books. */
function WaiveDrawer({
  playerId,
  playerName,
  team,
  lg,
  onClose,
  onReleased,
}: {
  playerId: string;
  playerName: string;
  team: string;
  lg: LG;
  onClose: () => void;
  /** He is a free agent now: show who can sign him. */
  onReleased: () => void;
}) {
  const [mode, setMode] = useState<"waive" | "buyout" | "stretch">("waive");
  const stretch = mode === "stretch";
  const buyout = mode === "buyout";
  const contract = lg.contracts.find((c) => c.playerId === playerId);
  const full = contract ? computeWaive(contract, lg.contracts) : null;
  // Null until he asks to change it: the usual amount.
  const [giveBack, setGiveBack] = useState<number | null>(null);
  // What is being typed, so the commas don't move under the cursor.
  const [typed, setTyped] = useState<string | null>(null);
  if (!contract || !full) return null;
  const usual = full.usualGiveBack;
  const gives = Math.max(0, Math.min(giveBack ?? usual, full.unearned));
  const w = buyout ? computeWaive(contract, lg.contracts, gives) : full;

  const current = currentSalary(contract);
  const noDead = w.guaranteedTotal <= 0;
  const spread = stretch ? w.stretch : null;
  const schedule = spread ? w.stretchedYears : w.straightYears;
  const option = contract.years.find((y) => y.leagueYear > YEAR_STR && isOption(y));
  const laterOpen = contract.years.filter((y) => y.leagueYear > YEAR_STR && isOpenOn(contract, y));
  const scheduleTotal = schedule.reduce((s, y) => s + y.salary, 0);
  const stretchIllegal = !!spread && !spread.legal;
  const nick = teamNickname(team);
  // The usual amount is known for a last season. With more of them owed the
  // reported ones run higher and follow no pattern, so it isn't called typical.
  const longDeal = full.straightYears.length > 1;

  // A team that buys a player out can't have him back until the later of a
  // year from the day the contract ends and the July 1 after its last season.
  const lastSeason = contract.years.filter((y) => y.salary > 0).at(-1)!.leagueYear;
  const freeOn = isoPlusDays(SIM_DATE, 2);
  const backOn = [isoPlusMonths(freeOn, 12), `${Number(lastSeason.slice(0, 4)) + 1}-07-01`].sort().at(-1)!;

  const doWaive = () => {
    dispatchMove({
      kind: "waive",
      label: buyout
        ? `Buyout: ${playerName} — gives back ${fmtM(gives)}, ${fmtM(w.guaranteedTotal)} dead`
        : noDead
        ? `Waive: ${playerName} — non-guaranteed, no dead money`
        : spread
          ? `Waive: ${playerName} · stretched — ${fmtM(spread.perYear)}/yr × ${spread.years}y`
          : `Waive: ${playerName} — ${fmtM(w.guaranteedTotal)} dead`,
      playerId,
      stretch: !!spread,
      ...(buyout && gives > 0 ? { buyout: Math.round(gives) } : {}),
    });
    // Waiving the fifteenth man is about the roster spot. Letting go of a
    // player on this much, or buying one out, is about where he goes next.
    if (buyout || current > C.nonTaxpayerMLE) onReleased();
    else onClose();
  };

  const choices = [
    { id: "waive" as const, label: "Waive", says: "He keeps all he is owed" },
    ...(full.unearned > 0 ? [{ id: "buyout" as const, label: "Buy out", says: "He gives some back to leave" }] : []),
    ...(full.stretch ? [{ id: "stretch" as const, label: "Waive & stretch", says: "Later seasons are spread out" }] : []),
  ];

  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[-8px_0_24px_rgba(33,29,19,0.08)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] p-4">
        <div className="flex items-center gap-2">
          <TeamLogo id={team} size={24} />
          <div className="text-sm font-semibold">Let a player go — {teamMeta(team).name}</div>
        </div>
        <button onClick={onClose} aria-label="Close" className="text-[var(--muted)] hover:text-[var(--text)]">✕</button>
      </div>
      <div className="flex flex-1 flex-col overflow-y-auto p-4">
        <div className="mb-1 text-base font-semibold">{playerName}</div>
        <div className="mb-4 text-xs text-[var(--muted)]">
          {fmtM(current)} this season{contract.bonusInSalary?.[YEAR_STR] ? `, ${fmtM(contract.bonusInSalary[YEAR_STR]!)} of it a trade bonus` : ""} ·{" "}
          {w.remainingSeasons === 1 ? "last year of his contract" : `${w.remainingSeasons} seasons left`}
          {full.open ? ` · owed ${fmtFull(full.guaranteedTotal)} if waived today` : ""}
        </div>
        {((w.open && !noDead) || laterOpen.length > 0) && (
          <div className="mb-4 space-y-1.5 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-3 text-[12.5px] leading-snug text-[var(--muted)]">
            {w.open && !noDead && (
              <p>
                {!w.open.earned
                  ? `${fmtFull(w.open.guaranteed)} of this season is guaranteed. He hasn't earned that much yet, so it is what waiving ${playerName} costs.`
                  : `${w.open.guaranteed > 0 ? `Only ${fmtFull(w.open.guaranteed)} of this season is guaranteed, and he has earned more than that` : "This season isn't guaranteed"}, so waiving ${playerName} costs what he has earned: ${w.open.days} days of pay, counting the two he spends on waivers.`}{" "}
                After {shortDate(w.open.lastDay)} he would be owed all of it.
              </p>
            )}
            {laterOpen.map((y) => (
              <p key={y.leagueYear}>
                {y.guaranteed ? `${fmtFull(y.guaranteed)} of his ${fmtM(y.salary)} for ${y.leagueYear} is guaranteed` : `His ${fmtM(y.salary)} for ${y.leagueYear} isn't guaranteed`}
                {y.fullOn ? ` until ${shortDate(y.fullOn)}` : " yet"}, so {y.guaranteed ? "that is what he is owed for it" : "nothing is owed for it"}.
              </p>
            ))}
          </div>
        )}

        {noDead ? (
          <div className="mb-4 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-3 text-[12.5px] leading-snug text-[var(--muted)]">
            This contract isn&apos;t guaranteed, so waiving {playerName} is a clean cut — no dead money, and the roster spot and cap room come free.
          </div>
        ) : (
          <>
            {choices.length > 1 && (
              <div className="mb-4 flex gap-1.5">
                {choices.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setMode(c.id)}
                    aria-pressed={mode === c.id}
                    className={`flex-1 rounded-md border px-2 py-1.5 text-left ${mode === c.id ? "border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_9%,transparent)]" : "border-[var(--border)] hover:border-[var(--border-strong)]"}`}
                  >
                    <span className={`block text-xs font-semibold ${mode === c.id ? "text-[var(--accent-ink)]" : ""}`}>{c.label}</span>
                    <span className="block text-[10.5px] leading-snug text-[var(--muted)]">{c.says}</span>
                  </button>
                ))}
              </div>
            )}
            {buyout && (
              <div className="mb-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px]">
                    He gives back <strong className="tabular">{fmtFull(gives)}</strong>
                    {giveBack === null && !longDeal && (
                      <span className="ml-1.5 rounded-[3px] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--tier-below_cap)]" style={{ background: "color-mix(in srgb, var(--tier-below_cap) 14%, transparent)" }}>
                        Typical
                      </span>
                    )}
                  </span>
                  <button onClick={() => setGiveBack(giveBack === null ? usual : null)} className="shrink-0 text-xs font-semibold text-[var(--accent-ink)] underline underline-offset-2">
                    {giveBack === null ? "Change" : "Reset"}
                  </button>
                </div>
                {giveBack === null ? (
                  <p className="mt-1 text-[12px] leading-snug text-[var(--muted)]">
                    {usual < full.unearned
                      ? `What a minimum contract with his next team would pay him ${IN_SEASON ? `from ${shortDate(freeOn)}` : "this season"}, so he comes out even.`
                      : "All he is still owed, which is no more than a new minimum contract would pay him."}
                    {longDeal && " With more than one season owed, players have given back more: Kemba Walker, $20M of $73.7M in 2021."}
                  </p>
                ) : (
                  <div className="mt-2">
                    <div className="mb-2 flex items-center gap-2">
                      <span className="text-[var(--muted)]">$</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Amount he gives back, in dollars"
                        value={typed ?? Math.round(gives).toLocaleString("en-US")}
                        onChange={(e) => {
                          setTyped(e.target.value);
                          setGiveBack(Number(e.target.value.replace(/\..*$|\D/g, "")) || 0);
                        }}
                        onBlur={() => setTyped(null)}
                        className="tabular w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-sm"
                      />
                    </div>
                    <input
                      type="range"
                      aria-label="Amount he gives back"
                      min={0}
                      max={full.unearned}
                      step={10_000}
                      value={gives}
                      onChange={(e) => setGiveBack(Number(e.target.value))}
                      className="w-full accent-[var(--accent)]"
                    />
                    <div className="tabular mb-2 flex justify-between text-[10px] text-[var(--muted)]">
                      <span>$0</span>
                      <span>{fmtM(full.unearned)}, all he hasn&apos;t earned yet</span>
                    </div>
                    <div className="text-[11.5px] leading-snug text-[var(--muted)]">
                      <div className="mb-0.5 font-semibold text-[var(--text)]">What others gave back</div>
                      {REPORTED_BUYOUTS.map((b) => (
                        <div key={b.player} className="flex justify-between gap-2">
                          <span>
                            <a href={b.source} target="_blank" rel="noopener noreferrer" className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text)]">{b.player}</a>, {b.when}
                          </span>
                          <span className="tabular shrink-0">{b.gaveBack} of {b.of}</span>
                        </div>
                      ))}
                      <p className="mt-1">{REPORTED_BUYOUTS_NOTE}</p>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="mb-3 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-[12.5px]">
              {buyout && (
                <>
                  <div className="flex justify-between py-0.5 text-[var(--muted)]">
                    <span>{w.straightYears.length > 1 ? "He is owed" : "Owed this season"}</span>
                    <span className="tabular">{fmtFull(full.guaranteedTotal)}</span>
                  </div>
                  <div className="flex justify-between py-0.5 text-[var(--muted)]">
                    <span>He gives back</span>
                    <span className="tabular">−{fmtFull(full.guaranteedTotal - w.guaranteedTotal)}</span>
                  </div>
                </>
              )}
              {schedule.length > 1 &&
                schedule.map((y) => (
                  <div key={y.leagueYear} className="flex justify-between py-0.5 text-[var(--muted)]">
                    <span>{buyout ? `Left for ${y.leagueYear}` : y.leagueYear}</span>
                    <span className="tabular">{fmtFull(y.salary)}</span>
                  </div>
                ))}
              <div className={`flex justify-between font-semibold ${buyout || schedule.length > 1 ? "mt-1 border-t border-[var(--border)] pt-1.5" : "py-0.5"}`}>
                <span>Dead money for the {nick}</span>
                <span className="tabular text-[var(--tier-second_apron)]">{fmtFull(scheduleTotal)}</span>
              </div>
            </div>

            <div className="mb-4 text-[11.5px] leading-snug text-[var(--muted)]">
              {buyout
                ? `${w.straightYears.length > 1 ? "The cut comes off each season in proportion to what is left of it. " : ""}The ${nick} can't sign him again until ${shortDate(backOn)} (Art. VII §7(d)(5)).`
                : spread
                ? `Art. VII §7(d)(6): ${spread.from > YEAR_STR ? "this season's salary stays, and " : ""}the ${fmtM(spread.amount)} ${spread.from > YEAR_STR ? "after it" : "guaranteed"} spreads evenly over ${spread.years} seasons (2 × ${spread.seasons} + 1).`
                : `It stays on the books as it was scheduled.${w.stretch ? "" : " Since September 1 a stretch can only spread the seasons after this one, and nothing is owed for those."}`}
              {option &&
                (option.guarantee === "team_option"
                  ? ` His ${option.leagueYear} team option goes with the contract: nothing is owed for it.`
                  : option.guaranteed === 0
                    ? ` Nothing of his ${option.leagueYear} ${option.guarantee.replace("_", " ")} is guaranteed, so nothing is owed for it.`
                    : ` His ${option.leagueYear} ${option.guarantee.replace("_", " ")} is owed as if he had picked it up${option.guaranteed != null ? `, up to the ${fmtM(option.guaranteed)} that is guaranteed` : ""}.`)}
            </div>

            {stretchIllegal && (
              <div
                className="mb-4 rounded-md border px-2.5 py-1.5 text-[11.5px] leading-snug"
                style={{ borderColor: "var(--tier-second_apron)", background: "color-mix(in srgb, var(--tier-second_apron) 8%, transparent)" }}
              >
                <span className="mr-1 font-bold text-[var(--tier-second_apron)]">⚠</span>
                A stretch isn&apos;t allowed if a team&apos;s waived players would take more than 15% of the cap ({fmtM(C.salaryCap * 0.15)}) in any future season. With {fmtM(spread.perYear)} a season for {playerName}, they would.
              </div>
            )}
          </>
        )}

        <button
          onClick={doWaive}
          disabled={stretchIllegal}
          className="rounded-md px-3 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: "var(--tier-second_apron)" }}
        >
          {buyout ? `Buy out ${playerName}` : spread ? `Waive & stretch ${playerName}` : `Waive ${playerName}`}
        </button>
      </div>
    </div>
  );
}

/** Trade finder: pick a target + acquirer, get ranked legal packages. */
function TradeFinderDrawer({
  board,
  lg,
  tradeDate,
  onClose,
  onLoad,
}: {
  board: string[];
  lg: LG;
  tradeDate: string;
  onClose: () => void;
  onLoad: (acquirer: string, seller: string, targetId: string, playerIds: string[], sweetenerIds?: string[]) => void;
}) {
  // "forward" = pick your team + a target, see what you can send. "reverse" =
  // pick a player, see what the whole league would legally offer for him.
  // Forward is the default: you arrive here from your own board, already
  // holding a team, wanting someone.
  const [mode, setMode] = useState<"reverse" | "forward">("forward");
  const [acquirer, setAcquirer] = useState<string>(board[0] ?? TEAM_IDS[0]!);
  const [q, setQ] = useState("");
  const [posFilter, setPosFilter] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<"impact" | "salary">("impact");
  const [targetId, setTargetId] = useState<string | null>(null);

  const capHolds = useMemo(() => Object.fromEntries(TEAM_IDS.map((t) => [t, lg.teamHolds(t)])), [lg]);

  // Target/player search pool — filtered by position, sorted by impact or salary.
  const candidates = useMemo(
    () =>
      lg.contracts
        .filter(
          (c) =>
            currentSalary(c) > 0 &&
            tradeableOn(c, tradeDate) &&
            !c.deadMoney &&
            (mode === "reverse" || c.teamId !== acquirer),
        )
        .filter((c) => !posFilter || positionOf(c.playerId) === posFilter)
        .sort((a, b) =>
          sortBy === "salary" ? currentSalary(b) - currentSalary(a) : impactScoreOf(b) - impactScoreOf(a),
        ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lg.contracts, acquirer, mode, posFilter, sortBy, tradeDate],
  );
  const list = (q ? candidates.filter((c) => c.playerName.toLowerCase().includes(q.toLowerCase())) : candidates).slice(0, 50);

  const target = targetId ? lg.contracts.find((c) => c.playerId === targetId) : null;
  const forwardPackages = useMemo(
    () => (mode === "forward" && targetId ? findTradePackages(lg.data, acquirer, targetId, 3, 10, capHolds, tradeDate, lg) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, lg, acquirer, targetId, capHolds, tradeDate],
  );
  const reverseOffers = useMemo(
    () => (mode === "reverse" && targetId ? findOffersForPlayer(lg.data, targetId, 3, capHolds, tradeDate, lg) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, lg, targetId, capHolds, tradeDate],
  );

  const playerRow = (playerId: string, name: string, salary: number) => (
    <div key={playerId} className="flex items-center justify-between gap-2 text-sm">
      <span className="flex min-w-0 items-center gap-1.5">
        <ImpactPill c={lg.contracts.find((x) => x.playerId === playerId)} />
        <PosBadge playerId={playerId} />
        <span className="truncate">{name}</span>
      </span>
      <span className="tabular text-xs text-[var(--muted)]">{fmtM(salary)}</span>
    </div>
  );

  const packageCard = (pkg: TradePackage & { valueRatio?: number }, i: number, showAcquirer: boolean) => (
    <div key={i} className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2.5">
      {showAcquirer && (
        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold">
          <TeamLogo id={pkg.acquirer} size={16} /> {teamMeta(pkg.acquirer).name} offers
          {pkg.valueRatio != null && (
            <span className="ml-auto tabular text-[10px] font-normal text-[var(--muted)]">
              {Math.round(pkg.valueRatio * 100)}%{pkg.valueRatio >= 1.15 ? " · overpay" : pkg.valueRatio <= 0.85 ? " · light" : " · fair"}
            </span>
          )}
        </div>
      )}
      <div className="mb-1.5 space-y-1">
        {pkg.players.map((p) => playerRow(p.playerId, p.playerName, p.salary))}
        {pkg.players.length === 0 && (
          <div className="text-xs text-[var(--muted)]">
            No salary needed — <Term k="cap_room" className="underline decoration-dotted underline-offset-2">absorbed into cap room</Term>
          </div>
        )}
        {pkg.sweeteners.length > 0 && (
          <div className="mt-1 border-t border-dashed border-[var(--border)] pt-1">
            <div className="label !text-[9px]">{teamMeta(pkg.seller).name} also sends</div>
            {pkg.sweeteners.map((p) => playerRow(p.playerId, p.playerName, p.salary))}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between border-t border-[var(--border)] pt-1.5 text-[11px] text-[var(--muted)]">
        <span className="tabular">out {fmtM(pkg.outSalary)} · in {fmtM(pkg.inSalary)} · value {pkg.valueGiven}</span>
        <button
          onClick={() => onLoad(pkg.acquirer, pkg.seller, targetId!, pkg.players.map((p) => p.playerId), pkg.sweeteners.map((p) => p.playerId))}
          className="rounded border border-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent-ink)] hover:bg-[var(--accent)] hover:text-white"
        >
          Load into board
        </button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[-8px_0_24px_rgba(33,29,19,0.08)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] p-4">
        <div className="text-sm font-semibold">Trade finder</div>
        <button onClick={onClose} className="text-[var(--muted)] hover:text-[var(--text)]">✕</button>
      </div>

      <div className="flex gap-1 border-b border-[var(--border)] p-3">
        {([["forward", "Trade for a player"], ["reverse", "Offers for a player"]] as const).map(([m, label]) => (
          <button
            key={m}
            onClick={() => { setMode(m); setTargetId(null); }}
            className={`flex-1 rounded-md border px-2 py-1.5 text-xs font-semibold ${mode === m ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border)] text-[var(--muted)] hover:brightness-150"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "forward" && (
        <div className="border-b border-[var(--border)] p-3">
          <label className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--muted)]">Acquiring team</label>
          <select
            value={acquirer}
            onChange={(e) => { setAcquirer(e.target.value); setTargetId(null); }}
            className="w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-sm"
          >
            {[...TEAM_IDS].sort(byNickname).map((t) => (<option key={t} value={t}>{teamMeta(t).name}</option>))}
          </select>
        </div>
      )}

      {target ? (
        <div className="flex flex-1 flex-col overflow-y-auto">
          <div className="flex items-center justify-between border-b border-[var(--border)] p-3">
            <div className="flex items-center gap-2 text-sm">
              <ImpactPill c={target} />
              <PosBadge playerId={target.playerId} />
              <span className="font-semibold">{target.playerName}</span>
              <span className="tabular text-xs text-[var(--muted)]">{fmtM(currentSalary(target))} · {teamMeta(target.teamId).name}</span>
            </div>
            <button onClick={() => setTargetId(null)} className="text-xs text-[var(--muted)] hover:text-[var(--text)]">Change</button>
          </div>
          {mode === "reverse" ? (
            <>
              <div className="p-3 text-xs text-[var(--muted)]">
                {reverseOffers.length
                  ? `${reverseOffers.length} legal offer${reverseOffers.length > 1 ? "s" : ""} for ${target.playerName}, best value first — every one is executable:`
                  : `No team has a legal offer for ${target.playerName} right now with up to three players a side beside him. He may be too expensive to match, or restricted.`}
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto px-3 pb-4">
                {reverseOffers.map((o, i) => packageCard(o, i, true))}
              </div>
            </>
          ) : (
            <>
              <div className="p-3 text-xs text-[var(--muted)]">
                {forwardPackages.length
                  ? `${forwardPackages.length} legal package${forwardPackages.length > 1 ? "s" : ""} from ${teamMeta(acquirer).name} (salary fit, then least value given):`
                  : `Nothing legal found for ${target.playerName} with up to three players from ${teamMeta(acquirer).name} and up to three more from ${teamMeta(target.teamId).name}. A bigger trade, or one with a third team, may still work on the board.`}
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto px-3 pb-4">
                {forwardPackages.map((pkg, i) => packageCard(pkg, i, false))}
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1.5 px-3 pt-3">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === "reverse" ? "Search any player…" : "Search a target player…"} className="flex-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-sm" />
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as "impact" | "salary")} className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-2 text-xs">
              <option value="impact">Impact</option>
              <option value="salary">Salary</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-1 px-3 pt-2">
            {([null, "PG", "SG", "SF", "PF", "C"] as const).map((p) => (
              <button
                key={p ?? "all"}
                onClick={() => setPosFilter(p)}
                className={`rounded-[4px] border px-2 py-0.5 text-[10px] font-medium ${posFilter === p ? "border-[var(--accent)] text-[var(--accent-ink)]" : "border-[var(--border)] text-[var(--muted)] hover:brightness-150"}`}
              >
                {p ?? "All"}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
            {list.map((c) => (
              <button key={c.playerId} onClick={() => setTargetId(c.playerId)} className="mb-1 flex w-full items-center justify-between gap-2 rounded-md bg-[var(--panel-2)] px-3 py-2 text-left text-sm hover:brightness-125">
                <span className="flex min-w-0 items-center gap-2">
                  <ImpactPill c={c} />
                  <PosBadge playerId={c.playerId} />
                  <span className="truncate">{c.playerName}</span>
                  <span className="text-[10px] text-[var(--muted)]">{c.teamId}</span>
                </span>
                <span className="tabular text-xs text-[var(--muted)]">{fmtM(currentSalary(c))}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
