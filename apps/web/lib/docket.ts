import { ASSIGNMENT_EXCEPTIONS, matchRuleLabel, matchableIncoming, usesExpandedPiece, classifyTier, type ApronTier, type AssignmentException, type TeamTradeSummary, type TpeUse } from "@apron/cba-engine";
import { C, EXCEPTION_LABEL, teamMeta, feedStateOf, isRowFCapped } from "@/lib/league";
import { pickShareLabel, swapShareLabel, type DecodedSwap } from "@/lib/trade-share";
import { fmtM, hardCapCause } from "@/lib/format";

// ---------------------------------------------------------------------------
// The docket's PURE half: assemble a trade's ledger, its receipt of rules, and
// its durable consequences. Split out of TradeDocket.tsx so the server can call
// it — that file is "use client", and importing a plain function across that
// boundary hands a server component a client reference, not the function. The
// news cards are rendered on the server and need exactly these three.
// ---------------------------------------------------------------------------

export interface DocketLine {
  label: string;
  amount?: number;
  /** The part of `amount` that is a trade bonus this trade pays him. */
  bonus?: number;
  pick?: boolean;
  playerId?: string;
}

export interface DocketTeam {
  teamId: string;
  tier: ApronTier;
  getsTotal: number;
  sendsTotal: number;
  gets: DocketLine[];
  sends: DocketLine[];
  tpeUse?: TpeUse;
  /** A signing exception that took incoming salary by assignment. */
  exception?: { used: AssignmentException; amount: number };
}

/** Assemble the docket from a staged trade — the ONE source for the board,
 * the trade machine, the share modal, and the downloaded card. */
export function buildDocket(
  players: { playerId: string; from: string; to: string }[],
  picks: Record<string, { from: string; to: string }>,
  verdictTeams: {
    teamId: string;
    incomingSalary: number;
    outgoingSalary: number;
    postTradeTier: ApronTier;
    exceptionAbsorbed?: number;
    exceptionUsed?: AssignmentException;
  }[],
  nameOf: (id: string) => string,
  /** His salary: what he counts for the team sending him, or for the team
   * getting him, which pays any trade bonus. */
  salaryOf: (id: string, side: "to" | "from") => number,
  tpeUse?: Record<string, TpeUse>,
  swaps: DecodedSwap[] = [],
): DocketTeam[] {
  const touched = (t: string) =>
    players.some((p) => p.from === t || p.to === t) ||
    Object.values(picks).some((m) => m.from === t || m.to === t) ||
    swaps.some((s) => s.favoredTo === t || s.otherTeam === t);
  return verdictTeams
    .filter((t) => touched(t.teamId))
    .map((t) => {
      // A swap right is incoming for the favored team ("to") and outgoing for
      // the team whose pick it encumbers ("from"), so it books on both legs.
      const swapSide = (dir: "to" | "from") =>
        swaps.filter((s) => (dir === "to" ? s.favoredTo : s.otherTeam) === t.teamId);
      const side = (dir: "to" | "from"): DocketLine[] => [
        ...players
          .filter((p) => p[dir] === t.teamId)
          .map((p) => {
            const amount = salaryOf(p.playerId, dir);
            const bonus = dir === "to" ? amount - salaryOf(p.playerId, "from") : 0;
            return { label: nameOf(p.playerId), amount, playerId: p.playerId, ...(bonus > 0 ? { bonus } : {}) };
          }),
        ...Object.entries(picks)
          .filter(([, m]) => m[dir] === t.teamId)
          .map(([id]) => ({ label: pickShareLabel(id), pick: true })),
        ...swapSide(dir).map((s) => ({ label: swapShareLabel(s, t.teamId), pick: true })),
      ];
      return {
        teamId: t.teamId,
        tier: t.postTradeTier,
        getsTotal: t.incomingSalary,
        sendsTotal: t.outgoingSalary,
        gets: side("to"),
        sends: side("from"),
        tpeUse: tpeUse?.[t.teamId],
        ...(t.exceptionUsed && t.exceptionAbsorbed ? { exception: { used: t.exceptionUsed, amount: t.exceptionAbsorbed } } : {}),
      };
    });
}

const nameList = (names: string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** "Kris Dunn for Zeke Nnaji, and Rui Hachimura for Aaron Gordon": who a team
 * matched against whom, when its side only works in parts. A player sent for
 * nobody is said to be. */
export function piecesText(t: Pick<TeamTradeSummary, "pieces">): string {
  const parts = (t.pieces ?? []).map((p) => (p.inNames.length ? `${nameList(p.outNames)} for ${nameList(p.inNames)}` : `${nameList(p.outNames)} for no one`));
  return parts.length <= 2 ? parts.join(", and ") : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

export interface DocketCheck {
  ok: boolean;
  text: string;
}

/** The receipt lines — every rule a legal deal passes, or every reason it
 * fails. Shared by the pinned docket, the share modal, and the cards, so no
 * surface can tell a different story. */
export function buildChecks(opts: {
  legal: boolean;
  involved: TeamTradeSummary[];
  tpeUse?: Record<string, TpeUse>;
  violationReasons: string[];
  extraViolations: string[];
  /** An outright FIRST moved — Stepien only governs firsts, so a 2nds-only
   * deal must not claim the rule was checked. */
  hasFirsts: boolean;
}): DocketCheck[] {
  const { legal, involved, tpeUse, violationReasons, extraViolations, hasFirsts } = opts;
  if (!legal) {
    return [
      ...violationReasons.map((text) => ({ ok: false, text })),
      ...extraViolations.map((text) => ({ ok: false, text })),
    ];
  }
  return [
    ...involved
      // Only claim a matching rule when salary actually needed matching —
      // a leg fully absorbed by an exception is legal for a different reason.
      .filter((t) => matchableIncoming(t) > 0)
      .map((t) => {
        const absorbed = t.tpeAbsorbed ?? 0;
        const viaException = t.exceptionAbsorbed ?? 0;
        const matchable = matchableIncoming(t);
        const subject =
          absorbed > 0
            ? `${t.teamId} matches ${fmtM(matchable)} after ${fmtM(absorbed)} TPE absorption against ${fmtM(t.outgoingSalary)} out`
            : viaException > 0
              ? `${t.teamId} matches ${fmtM(matchable)} after its ${EXCEPTION_LABEL[t.exceptionUsed!]} exception takes ${fmtM(viaException)}, against ${fmtM(t.outgoingSalary)} out`
              : `${t.teamId} takes back ${fmtM(t.incomingSalary)} against ${fmtM(t.outgoingSalary)} out`;
        const short = t.notGuaranteed ? ` (${nameList(t.notGuaranteed.map((p) => `${p.name} counts for ${fmtM(p.counts)} of his ${fmtM(p.salary)}`))}, because the rest isn't guaranteed)` : "";
        return {
          ok: true,
          text: t.pieces ? `${subject}${short}, matched in ${t.pieces.length} parts: ${piecesText(t)}` : `${subject}${short} — legal under ${matchRuleLabel(t.matchingRule, C)}`,
        };
      }),
    ...involved
      .filter((t) => (t.tpeAbsorbed ?? 0) > 0)
      .map((t) => {
        const use = tpeUse?.[t.teamId];
        const label = use?.label ? `the ${use.label}` : "a traded-player exception";
        const kind = use ? (isRowFCapped(use) ? "pre-existing" : "created this offseason") : undefined;
        return {
          ok: true,
          text: `${t.teamId} absorbs ${fmtM(t.tpeAbsorbed!)} into ${label}${kind ? ` (${kind})` : ""} — no matching needed for that salary`,
        };
      }),
    // A signing exception that took a contract by assignment (Art. VII
    // §6(d)(1), §6(e)(1), §6(g)(1)), and the hard cap rows A and B set.
    ...involved
      .filter((t) => (t.exceptionAbsorbed ?? 0) > 0 && t.exceptionUsed)
      .map((t) => {
        const row = ASSIGNMENT_EXCEPTIONS[t.exceptionUsed!].row;
        return {
          ok: true,
          text: `${t.teamId} takes ${fmtM(t.exceptionAbsorbed!)} into its ${EXCEPTION_LABEL[t.exceptionUsed!]} exception — no matching needed for that salary${
            row ? `, and hard-capped at the first apron (${fmtM(C.firstApron)}) for the rest of the league year` : ""
          }`,
        };
      }),
    // Row F consequence: spending a Regular-Season-arisen TPE freezes the 1st
    // apron. A current-offseason-arisen TPE is exempt until next season.
    ...involved
      .filter((t) => {
        const use = tpeUse?.[t.teamId];
        return (t.tpeAbsorbed ?? 0) > 0 && use != null && isRowFCapped(use);
      })
      .map((t) => ({
        ok: true,
        text: `${t.teamId} used a traded-player exception that arose in the regular season — hard-capped at the first apron (${fmtM(C.firstApron)}) for the rest of the league year`,
      })),
    // Row J: an exception that came from a sign-and-trade caps at the second.
    ...involved
      .filter((t) => (t.tpeAbsorbed ?? 0) > 0 && tpeUse?.[t.teamId]?.signAndTrade)
      .map((t) => ({
        ok: true,
        text: `${t.teamId} used a traded-player exception that came from a sign-and-trade — hard-capped at the second apron (${fmtM(C.secondApron)}) for the rest of the league year`,
      })),
    // Real-July hard caps the deal respects — named so readers can check.
    ...involved
      .filter((t) => t.incomingSalary > 0 && Number.isFinite(feedStateOf(t.teamId).hardCap))
      .map((t) => {
        const fs = feedStateOf(t.teamId);
        return {
          ok: true,
          text: `${t.teamId} stays ${fmtM(fs.hardCap - t.postTradeSalary)} under the hard cap from a real move this offseason${hardCapCause(fs.hardCapSource) ? ` (${hardCapCause(fs.hardCapSource)})` : ""}`,
        };
      }),
    ...involved
      .filter((t) => classifyTier(t.postTradeSalary, C) === "second_apron")
      .map((t) => ({
        ok: true,
        text: `${t.teamId} finish over the second apron — no aggregating and no cash, as required`,
      })),
    ...(hasFirsts
      ? [{ ok: true, text: "Stepien rule satisfied — no team left without firsts in consecutive future drafts" }]
      : []),
  ];
}

export interface MoveConsequence {
  team: string;
  severity: "cap" | "restrict" | "note";
  text: string;
}

/** Durable cap/rule implications of a STAGED trade — surfaced even when the
 * deal is legal, so you can see what it commits each team to: hard caps it
 * triggers, second-apron restrictions it turns on, and the two-month
 * aggregation freeze on everyone acquired. */
export function tradeConsequences(
  teams: TeamTradeSummary[],
  tpeUse: Record<string, TpeUse> | undefined,
  holdsOf: (t: string) => number,
  /** Engine rule checks — used to surface the row-H aggregation / row-I cash
   * second-apron hard caps, which finish at/below 2A so no tier change shows. */
  checks?: { ruleId?: string; ok?: boolean; teamId?: string }[],
  /** Who each team takes in. A replayed real trade passes it, so a cap whose
   * recorded source is this very trade is not read as one it already had. */
  incomingNames?: (team: string) => string[],
): MoveConsequence[] {
  const out: MoveConsequence[] = [];
  const cappedNew = new Set<string>();
  const name = (t: string) => teamMeta(t).name;
  // A trade can trigger a hard cap the team already carries a stricter one
  // of. Charlotte sent cash in the Sep 27 Hield trade — a second-apron cap
  // (row I) — but has been capped at the FIRST apron since it absorbed
  // Finney-Smith into its mid-level in July; "now hard-capped at the second
  // apron" told a reader its ceiling had moved up. Say what the trade
  // triggers and which cap actually binds.
  //
  // The same line twice is the other case. On Dec 3, 2026 New Orleans took
  // Jalen Green with expanded matching and Phoenix sent $3 million with him:
  // a first-apron cap and a second-apron one, each the line the team had
  // carried since the summer (Mathurin's mid-level, Kennard's). "Now
  // hard-capped" said something had changed.
  const capped = (team: string, line: number, lineLabel: string, why: string): MoveConsequence => {
    const fs = feedStateOf(team);
    const cause = hardCapCause(fs.hardCapSource);
    if (fs.hardCap < line) {
      return {
        team,
        severity: "note",
        text: `${name(team)} also trigger a ${lineLabel} hard cap — ${why} — but the first-apron cap they already carry${cause ? ` from ${cause}` : ""} is the one that binds.`,
      };
    }
    const thisTrade = (incomingNames?.(team) ?? []).some((n) => fs.hardCapSource?.includes(n));
    if (fs.hardCap === line && !thisTrade) {
      return {
        team,
        severity: "note",
        text: `${name(team)} trigger a ${lineLabel} hard cap — ${why} — the line they already carry${cause ? ` from ${cause}` : ""}.`,
      };
    }
    return { team, severity: "cap", text: "" };
  };
  const poss = (t: string) => { const n = teamMeta(t).name; return n.endsWith("s") ? `${n}'` : `${n}'s`; };
  for (const t of teams) {
    const belowAprons = t.preTradeTier !== "first_apron" && t.preTradeTier !== "second_apron";
    const matchable = matchableIncoming(t);
    // Cap-room absorption (§6(j)(1)(v)) triggers no cap; the expanded formula
    // (row E) does — same test the session ledger uses.
    const absorption = Math.max(0, C.salaryCap - t.preTradeSalary - holdsOf(t.teamId)) + t.outgoingCapSalary + 250_000;
    if (usesExpandedPiece(t) || (belowAprons && !t.noExpanded && matchable > t.outgoingSalary + 1 && matchable > absorption + 1)) {
      cappedNew.add(t.teamId);
      // In parts, a team can take back less than it sends overall and still
      // have used the expanded exception for one of them.
      const used = `they used expanded matching, taking back more than 100% + $250k of what they sent out${matchable > t.outgoingSalary + 1 ? "" : " in one part of the deal"}`;
      const already = capped(t.teamId, C.firstApron, "first-apron", used);
      out.push(
        already.severity === "note"
          ? already
          : {
              team: t.teamId,
              severity: "cap",
              text: `${name(t.teamId)} are now hard-capped at the first apron (${fmtM(C.firstApron)}) for the rest of the season — ${used}.`,
            },
      );
    }
    const use = tpeUse?.[t.teamId];
    if (!cappedNew.has(t.teamId) && (t.tpeAbsorbed ?? 0) > 0 && use != null && isRowFCapped(use)) {
      cappedNew.add(t.teamId);
      out.push({
        team: t.teamId,
        severity: "cap",
        text: `${name(t.teamId)} are now hard-capped at the first apron (${fmtM(C.firstApron)}) — they spent a traded-player exception that arose in the regular season (restriction row F).`,
      });
    }
    if (!cappedNew.has(t.teamId) && (t.tpeAbsorbed ?? 0) > 0 && use?.signAndTrade) {
      cappedNew.add(t.teamId);
      const why = "they spent a traded-player exception that came from a sign-and-trade (restriction row J)";
      const already = capped(t.teamId, C.secondApron, "second-apron", why);
      out.push(
        already.severity === "note"
          ? already
          : {
              team: t.teamId,
              severity: "cap",
              text: `${name(t.teamId)} are now hard-capped at the second apron (${fmtM(C.secondApron)}) for the rest of the season — ${why}.`,
            },
      );
    }
    // Rows A and B: the bi-annual and the non-taxpayer mid-level hard-cap a
    // team that acquires a player with one, as they do a team that signs one.
    const viaRow = t.exceptionUsed && (t.exceptionAbsorbed ?? 0) > 0 ? ASSIGNMENT_EXCEPTIONS[t.exceptionUsed].row : null;
    if (viaRow && !cappedNew.has(t.teamId)) {
      cappedNew.add(t.teamId);
      const why = `they acquired a player with the ${EXCEPTION_LABEL[t.exceptionUsed!]} exception (Art. VII §2(e), row ${viaRow})`;
      const already = capped(t.teamId, C.firstApron, "first-apron", why);
      out.push(
        already.severity === "note"
          ? already
          : {
              team: t.teamId,
              severity: "cap",
              text: `${name(t.teamId)} are now hard-capped at the first apron (${fmtM(C.firstApron)}) for the rest of the season — ${why}.`,
            },
      );
    }
    // Row H / row I: aggregating salaries or sending cash is LEGAL if the team
    // finishes at/below the second apron, but it hard-caps them there for the
    // season — and since the tier doesn't change, nothing else would say so.
    const aggCap = checks?.some((c) => c.ok && c.teamId === t.teamId && c.ruleId === "hard_cap_second_apron_aggregation");
    const cashCap = checks?.some((c) => c.ok && c.teamId === t.teamId && c.ruleId === "hard_cap_second_apron_cash");
    if ((aggCap || cashCap) && !cappedNew.has(t.teamId)) {
      cappedNew.add(t.teamId);
      const why = aggCap ? "they aggregated salaries to match one incoming player (Art. VII §2(e), row H)" : "they sent cash in the trade (row I)";
      const already = capped(t.teamId, C.secondApron, "second-apron", why.replace(/^they /, "they "));
      out.push(
        already.severity === "note"
          ? already
          : {
              team: t.teamId,
              severity: "cap",
              text: `${name(t.teamId)} are now hard-capped at the second apron (${fmtM(C.secondApron)}) for the season — ${why}.`,
            },
      );
    }
    const tier = tierConsequence(t.teamId, t.postTradeTier);
    if (tier && !(t.postTradeTier === "first_apron" && cappedNew.has(t.teamId))) out.push(tier);
    if (t.incomingSalary > 0) {
      out.push({
        team: t.teamId,
        severity: "note",
        text: `${poss(t.teamId)} incoming players can't be aggregated in another trade for ~2 months.`,
      });
    }
  }
  return out;
}

/**
 * What a team's finishing tier costs it. Shared so a real signing that crosses
 * an apron says exactly what a staged trade that crosses it says — DeRozan's
 * minimum put Denver over the second apron, and a card that showed the new
 * number without the restrictions it turns on would be burying the story.
 */
export function tierConsequence(team: string, tier: ApronTier): MoveConsequence | null {
  const label = teamMeta(team).name;
  if (tier === "second_apron")
    return {
      team,
      severity: "restrict",
      text: `${label} are over the second apron — no aggregating salaries, no cash in a trade, no mid-level, and a future first can be frozen.`,
    };
  if (tier === "first_apron")
    return {
      team,
      severity: "restrict",
      text: `${label} are over the first apron — trades match dollar-for-dollar with no $250k cushion, and the taxpayer mid-level is the only one left.`,
    };
  return null;
}

/** Severity colours, shared by the consequence strip and the news card. */
export const SEV_COLOR: Record<MoveConsequence["severity"], string> = {
  cap: "var(--tier-second_apron)",
  restrict: "var(--tier-first_apron)",
  note: "var(--muted)",
};
