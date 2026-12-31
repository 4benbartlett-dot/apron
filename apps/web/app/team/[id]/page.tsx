"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { shortDate, spendingPower, tradeableOn } from "@apron/cba-engine";
import { DRAFT_PICKS, PICK_RIGHTS, biAnnualBarFor, type OwnFirstObligation } from "@apron/data";
import { C, TEAM_IDS, teamMeta, teamProjection, feedStateOf, consumedFor, exceptionClock, hardCapOrdinal, deadMoneyOf, PICK_YEARS, SIM_DATE, YEAR, mechanismReach, taxpayerMidLevelUses } from "@/lib/league";
import { useLeague } from "@/lib/store";
import { fmtM, fmtFull, hardCapCause } from "@/lib/format";
import { TeamLogo } from "@/components/TeamLogo";
import { TierBadge } from "@/components/TierBadge";
import { Thermometer } from "@/components/Thermometer";
import { DepthChart } from "@/components/DepthChart";
import { TeamProfile } from "@/components/TeamProfile";
import { ImpactPill, PosBadge } from "@/components/PlayerTags";
import { Tumbleweed } from "@/components/Tumbleweed";
import { SeasonOutlook } from "@/components/SeasonOutlook";
import { FilingSign, MonitorTag, PayrollGhosts, PayToggle, VacancySign, payIn, useRally, type PayUnit } from "@/components/TeamPageDetails";

export default function TeamWarRoom() {
  const params = useParams();
  const id = String(params.id || "").toUpperCase();
  const lg = useLeague();
  const [payUnit, setPayUnit] = useState<PayUnit>("season");
  const onLogo = useRally(id);

  if (!TEAM_IDS.includes(id)) {
    return <div className="text-[var(--muted)]">Unknown team “{id}”.</div>;
  }

  const meta = teamMeta(id);
  const sheet = lg.capSheet(id);
  const holds = lg.teamHolds(id);
  const committed = lg.teamSalary(id);
  const feed = feedStateOf(id);
  const consumed = consumedFor(lg.moves, id);
  const biAnnualBar = biAnnualBarFor(id, YEAR);
  // Match the offseason board: a team that operated under the cap has its
  // MLEs/BAE dead, and exceptions the real July already spent stay spent.
  // Exceptions and the aprons gate on APRON salary — signed money plus the
  // CBA's add-backs (unlikely bonuses, the 0/1-YOS minimum) — not on the cap
  // number: Toronto's $201.2M sheet is $208.1M against the first apron.
  const power = spendingPower(committed + holds, C, { apronSalary: sheet.apronSalary, roomTeam: feed.roomTeam, ...exceptionClock(lg.moves, id) });
  // The LIVE hard cap: the real-July feed AND anything the user's own staged
  // moves triggered this session (same source the board enforces). A team the
  // user just hard-capped can't cross that line with any further addition.
  const liveHardCap = lg.hardCapOf(id);
  const roster = lg.roster(id);
  const picks = DRAFT_PICKS[id] ?? { incoming: [], outgoing: [] };
  const spaceAfterHolds = C.salaryCap - committed - holds;
  const proj = teamProjection(id, lg.contracts);

  // Room under the binding hard cap: a cap already triggered (this session or
  // real July) caps EVERY addition; a mechanism whose USE would trigger a cap
  // caps to that apron. Take the tightest. A hard cap is tested on APRON
  // salary (Art. VII §2(e)): Toronto's $201.2M sheet has $964K under the first
  // apron once Quickley's, Barrett's and Poeltl's unlikely money is counted,
  // not $7.8M.
  const apron = sheet.apronSalary;
  const reach = (m: Parameters<typeof mechanismReach>[0]) => mechanismReach(m, apron, liveHardCap);

  // "What can this team do" summary — reflects what the real July already used,
  // and says WHY the team is limited.
  const usedTaxpayer = taxpayerMidLevelUses(lg.moves)[id];
  const canDo: string[] = [];
  if (spaceAfterHolds > 1_000_000)
    canDo.push(`~${fmtM(spaceAfterHolds)} in cap space, depending on which of its own free agents it keeps.`);
  const topExc = power.mechanisms.filter((m) => m.id !== "minimum" && m.id !== "cap_room").sort((a, b) => reach(b) - reach(a))[0];
  // An exception a hard cap has squeezed to nothing is not an exception. A team
  // sitting on its own line still HOLDS its taxpayer mid-level, but offering a
  // free agent "up to $0.0M via the Taxpayer MLE" describes a signing nobody
  // can make. Below a rookie minimum there is no deal to be had, so say the
  // true thing instead.
  const topExcRoom = topExc
    ? reach(topExc)
    : 0;
  // A hard cap counts minimum contracts too. Cleveland sits $45,045 under
  // its line and Golden State $347,568 under theirs: "minimum deals only"
  // promised a signing neither can make without sending salary out first.
  const hardCapRoom = Number.isFinite(liveHardCap) ? liveHardCap - apron : Infinity;
  if (topExc && topExcRoom >= C.minimumSalaries[0]!)
    canDo.push(`Can add an outside free agent up to ${fmtM(topExcRoom)} via the ${topExc.label}.`);
  else if (hardCapRoom < C.minimumSalaries[0]!)
    canDo.push(
      `No room to sign anyone: ${fmtFull(Math.max(0, hardCapRoom))} under its hard cap is less than the smallest minimum contract (${fmtFull(C.minimumSalaries[0]!)}). Adding a player means sending salary out first.`,
    );
  else
    canDo.push("Minimum deals only for outside free agents — no cap room, and no exception left big enough to use.");

  // Why it's limited: what the audited July actually did.
  if (feed.roomTeam)
    canDo.push(`Operated under the cap this July${consumed.room_mle ? " (used its Room MLE)" : ""}, so the non-taxpayer MLE and bi-annual exception are gone for the season.`);
  else if (biAnnualBar)
    canDo.push(`Used its bi-annual exception last season (${biAnnualBar.player}), so it has none this season.`);
  if (Number.isFinite(liveHardCap)) {
    // A cap tighter than the real-July feed means the user's own staged move
    // triggered it; attribute it so the "why" stays honest.
    const sessionTriggered = !Number.isFinite(feed.hardCap) || liveHardCap < feed.hardCap;
    const src = sessionTriggered ? "a move you've staged this session" : hardCapCause(feed.hardCapSource) ?? "";
    canDo.push(`Hard-capped at the ${hardCapOrdinal(liveHardCap)} apron${src ? ` — triggered by ${src}` : ""}, so it can't cross that line the rest of the season.`);
    // A sheet already past its own hard cap is a state the CBA does not let
    // persist, so the page has to account for it or the number reads as a bug.
    // One line: how far over, why, and what clears it. The arithmetic and the
    // sourcing behind that line live in feed-team-state.json and stay there.
    const over = committed - liveHardCap;
    if (over > 0 && !sessionTriggered && feed.pendingRelief)
      canDo.push(
        `${fmtM(over)} over it today — the reported deal isn't filed yet. ${feed.pendingRelief.short}`,
      );
  }

  if (sheet.isOverSecondApron)
    canDo.push("Over the second apron: can't aggregate salaries, no mid-level, no cash out, and its future first-rounder can be frozen.");
  else if (sheet.isOverFirstApron)
    canDo.push("Over the first apron: capped at 100% salary matching in trades.");
  else if (usedTaxpayer)
    canDo.push("Below the first apron, but a trade can bring back only what it sends plus $250,000.");
  else if (!feed.roomTeam)
    canDo.push("Below the first apron: full expanded salary-matching is available.");
  if (usedTaxpayer)
    canDo.push(
      `Used the taxpayer mid-level on ${usedTaxpayer.player ?? "a signing"}, so for the rest of the season it has no full mid-level or bi-annual, and can't sign a player released from a contract above ${fmtM(C.nonTaxpayerMLE)}, whatever its payroll (Art. VII §2(e)(2)(iii)(B)).`,
    );
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  canDo.push(
    (() => {
      // A forfeited pick is not owed to anyone — it is gone. Count it apart.
      const forfeited = picks.outgoing.filter((p) => /forfeit/i.test(p.headline)).length;
      const owed = picks.outgoing.length - forfeited;
      return `Draft capital: ${plural(picks.incoming.length, "extra incoming pick", "extra incoming picks")}, owes ${owed}${
        forfeited ? `, ${plural(forfeited, "pick forfeited to the league", "picks forfeited to the league")}` : ""
      }.`;
    })(),
  );

  return (
    <div>
      <div className="mb-5 flex items-center gap-4">
        <span onClick={onLogo} className="select-none">
          <TeamLogo id={id} size={56} flourish />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{meta.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <TierBadge tier={sheet.tier} />
            <span className="tabular text-sm text-[var(--muted)]">
              {fmtFull(committed)} committed
              {holds > 0 && ` + ${fmtM(holds)} FA holds`}
            </span>
            <span className="hidden sm:contents"><MonitorTag team={id} /></span>
          </div>
        </div>
        <div className="ml-auto flex gap-2">
          <Link href={`/?team=${id}`} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-semibold hover:bg-[var(--panel-2)]">Trade →</Link>
          <Link href={`/?sign=${id}`} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-semibold hover:bg-[var(--panel-2)]">Sign FAs →</Link>
        </div>
      </div>

      {/* On a phone the header has no room for it; it gets its own line. */}
      <div className="-mt-2 mb-4 empty:hidden sm:hidden"><MonitorTag team={id} /></div>

      <div className="panel mb-4 p-4">
        <div className="mb-2 text-sm font-semibold">What the {meta.name} can do today</div>
        <ul className="space-y-1.5 text-sm">
          {canDo.map((c, i) => (
            <li key={i} className="flex gap-2">
              <span className="text-[var(--tier-below_cap)]">›</span>
              <span>{c}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3">
          <Thermometer salary={committed} apronSalary={sheet.apronSalary} holds={holds} c={C} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {power.mechanisms.filter((m) => reach(m) > 0).map((m) => (
            <span key={m.id} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1 text-xs font-semibold">
              {m.label}
              <span className="tabular text-[var(--muted)]">{fmtM(reach(m))}</span>
            </span>
          ))}
        </div>
      </div>

      {proj && (
        <div className="panel mb-4 flex flex-wrap items-center gap-x-8 gap-y-3 p-4">
          <div>
            <div className="label !text-[10px]">Roster projection · 82-game pace</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="tabular text-2xl font-bold">{proj.projWins}-{82 - proj.projWins}</span>
              {proj.deltaWins !== 0 && (
                <span className="tabular text-sm font-semibold" style={{ color: proj.deltaWins > 0 ? "var(--tier-below_cap)" : "var(--tier-second_apron)" }}>
                  {proj.deltaWins > 0 ? "+" : ""}{proj.deltaWins} vs current
                </span>
              )}
            </div>
          </div>
          <div>
            <div className="label !text-[10px]">Projected net rating</div>
            <div className="tabular mt-1 flex items-baseline gap-2 text-lg font-semibold">
              {proj.projNrtg >= 0 ? "+" : ""}{proj.projNrtg.toFixed(1)}
              {proj.deltaNrtg !== 0 && (
                <span className="text-xs" style={{ color: proj.deltaNrtg > 0 ? "var(--tier-below_cap)" : "var(--tier-second_apron)" }}>
                  ({proj.deltaNrtg > 0 ? "+" : ""}{proj.deltaNrtg.toFixed(1)})
                </span>
              )}
            </div>
          </div>
          <div>
            <div className="label !text-[10px]">Current baseline</div>
            <div className="tabular mt-1 text-sm text-[var(--muted)]">{proj.baseWins} wins · {proj.baseNrtg >= 0 ? "+" : ""}{proj.baseNrtg.toFixed(1)} net</div>
          </div>
          <div className="w-full text-[11px] text-[var(--muted)] sm:w-auto sm:flex-1 sm:text-right">
            What this roster projects to over a full season at today&rsquo;s health. The season card below adds the team&rsquo;s record.
          </div>
        </div>
      )}

      <SeasonOutlook team={id} contracts={lg.contracts} moved={lg.moves.length > 0} />

      <div className="panel mb-4 p-4">
        <div className="mb-2 text-sm font-semibold">Team profile <span className="text-[var(--muted)]">· on-court identity + fit</span></div>
        <TeamProfile roster={roster} />
      </div>

      <div className="panel mb-4 p-4">
        <div className="mb-2 text-sm font-semibold">Projected rotation <span className="text-[var(--muted)]">· minutes by position, best players first</span></div>
        <DepthChart roster={roster} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="panel p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <span>Roster <span className="text-[var(--muted)]">({roster.length})</span></span>
            <VacancySign count={roster.length} />
            <span className="ml-auto"><PayToggle unit={payUnit} onChange={setPayUnit} /></span>
          </div>
          <div className="max-h-[50vh] space-y-1 overflow-y-auto">
            {roster.map((c, i) => (
              <div key={c.playerId} className="flex items-center justify-between rounded-md bg-[var(--panel-2)] px-2.5 py-1.5 text-sm">
                <span className="flex min-w-0 items-center gap-1.5">
                  <ImpactPill c={c} />
                  <PosBadge playerId={c.playerId} />
                  <span className="truncate">{c.playerName}</span>
                  {!tradeableOn(c, SIM_DATE) && (
                    <span className="shrink-0 text-[9px] font-bold text-[var(--tier-second_apron)]" title={c.restriction}>
                      {c.tradeableFrom ? `LOCKED · ${shortDate(c.tradeableFrom).replace(/, \d{4}$/, "").toUpperCase()}` : "NO-TRADE"}
                    </span>
                  )}
                </span>
                <span key={payUnit} className="tabular tp-roll shrink-0 text-[var(--muted)]" style={{ animationDelay: `${Math.min(i, 16) * 22}ms` }}>{payIn(payUnit, salaryOf(c))}</span>
              </div>
            ))}
          </div>
          <PayrollGhosts rows={deadMoneyOf(lg.contracts, id)} unit={payUnit} />
        </div>

        <div className="panel p-4">
          <div className="mb-2 text-sm font-semibold">Draft capital</div>
          {(() => {
            const rights = PICK_RIGHTS[id];
            // Layer the user's staged pick/swap trades on top of the real-world
            // ledger so draft capital tracks their moves. A pick id is
            // ORIGIN|YEAR|ROUND; a trade move records who sent it (`from`) and
            // where it lands (`to`). Moves made before from-tracking lack
            // `from`, so fall back to the origin heuristic for those.
            const sessionPicks = lg.moves.flatMap((m) => (m.kind === "trade" ? m.picks ?? [] : []));
            const sessionSwaps = lg.moves.flatMap((m) => (m.kind === "trade" ? m.pickSwaps ?? [] : []));
            const parsed = sessionPicks.map((p) => {
              const [origin, yr, rd] = p.id.split("|");
              return {
                id: p.id,
                to: p.to,
                origin: origin ?? "?",
                year: Number(yr),
                round: rd === "1" ? 1 : 2,
                sentByTeam: p.from !== undefined ? p.from === id : origin === id && p.to !== id,
                receivedByTeam: p.to === id,
              };
            });
            const sentOwnFirst = new Map<number, string>(); // own 1st traded out → new owner
            const reTraded = new Set<string>(); // "YEAR|ROUND|ORIGIN" of a held pick sent away
            for (const p of parsed) {
              if (p.sentByTeam && p.origin === id && p.round === 1) sentOwnFirst.set(p.year, p.to);
              else if (p.sentByTeam && p.origin !== id) reTraded.add(`${p.year}|${p.round}|${p.origin}`);
            }
            const sentIds = new Set(parsed.filter((p) => p.sentByTeam).map((p) => p.id));
            // Picks acquired (another team's pick, received and not later re-sent).
            const acquired = parsed.filter((p) => p.receivedByTeam && p.origin !== id && !sentIds.has(p.id));
            // Real-world incoming holdings the team re-traded away this session.
            const visibleHoldings = (rights?.holdings ?? []).filter(
              (h) => !h.overlapsPrior && !reTraded.has(`${h.year}|${h.round}|${h.origin ?? ""}`),
            );
            const swapsForTeam = sessionSwaps.filter((s) => s.favoredTo === id || s.otherTeam === id);
            // Group obligations by year — a team can have >1 leg on the same
            // year (e.g. PHI 2028 is both owed-to-BOS and protected-to-BKN), and
            // a Map keyed by year would silently drop all but the last.
            const oblByYear = new Map<number, OwnFirstObligation[]>();
            for (const o of rights?.ownFirstObligations ?? []) {
              const arr = oblByYear.get(o.year);
              if (arr) arr.push(o);
              else oblByYear.set(o.year, [o]);
            }
            // The tradeable window, stretched to cover any obligation the
            // ledger records beyond it.
            const firstYear = PICK_YEARS[0];
            const maxOwnYear = Math.max(PICK_YEARS[PICK_YEARS.length - 1]!, ...(rights?.ownFirstObligations ?? []).map((o) => o.year));
            const ownYears = Array.from({ length: maxOwnYear - firstYear + 1 }, (_, i) => firstYear + i);
            const chip = (color: string, text: string, title: string, key: string, cls = "") => (
              <span key={key} title={title} className={`tabular rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium ${cls}`}
                style={{ borderColor: color, color, background: `color-mix(in srgb, ${color} 8%, transparent)` }}>{text}</span>
            );
            const oblChip = (y: number, o: OwnFirstObligation, key: string) => {
              // A forfeiture reads like an owe — the pick is gone — but with no
              // counterparty: the league took it, and nobody sends it back.
              const color = o.status === "owed" || o.status === "forfeited" ? "var(--tier-second_apron)" : "var(--tier-taxpayer)";
              const label =
                o.status === "frozen" ? "frozen" : o.status === "forfeited" ? "forfeited" : o.status === "owed" ? `→ ${o.to ?? ""}` : o.status === "protected" ? `prot ${o.protection ?? ""}`.trim() : `swap w/ ${o.to ?? ""}`;
              // The league's two marks get their own ink: a forfeited year is
              // stamped onto the shelf, a frozen one catches the light.
              const mark = o.status === "forfeited" ? "dc-forfeited" : o.status === "frozen" ? "dc-frozen" : "";
              return chip(color, `’${y - 2000} ${label}`, o.note ?? `${y} first-rounder`, key, mark);
            };
            // PHX easter egg: when nearly every own first is encumbered or
            // already out the door, a tumbleweed rolls through the shelf.
            const bareYears = ownYears.filter(
              (y) => (oblByYear.get(y) ?? []).length > 0 || sentOwnFirst.has(y),
            ).length;
            return (
              <>
                <div className="label mb-1 !text-[10px]">Own first-rounders</div>
                <div className="relative mb-3 flex flex-wrap gap-1">
                  {id === "PHX" && bareYears >= 3 && <Tumbleweed />}
                  {ownYears.flatMap((y) => {
                    const legs = oblByYear.get(y) ?? [];
                    const chips = legs.map((o, j) => oblChip(y, o, `own${y}-${j}`));
                    const sent = sentOwnFirst.get(y);
                    if (sent)
                      chips.push(chip("var(--tier-second_apron)", `’${y - 2000} → ${sent}`, `${y} first-rounder — traded to ${sent} in your staged moves`, `own${y}-sess`));
                    if (!chips.length)
                      return [chip("var(--tier-below_cap)", `’${y - 2000} kept`, `${y} first-rounder — kept, clean`, `own${y}`)];
                    return chips;
                  })}
                </div>
                <div className="label mb-1 !text-[10px]">Incoming picks &amp; swap rights</div>
                <div className="mb-3 flex flex-wrap gap-1">
                  {visibleHoldings.map((h, i) => {
                    const kindTxt = h.kind === "outright" ? `from ${h.origin ?? h.counterparties?.[0] ?? "?"}` : h.kind === "swap_right" ? `swap ${h.favorable ?? ""}`.trim() : "conditional";
                    // An acquired pick the league then took (the Clippers' Indiana
                    // 2029): shown, struck, so the ledger says where it went
                    // rather than quietly losing a row.
                    if (h.forfeited)
                      return (
                        <span key={`h${i}`} title={h.note} className="dc-forfeited tabular rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium"
                          style={{ borderColor: "var(--tier-second_apron)", color: "var(--tier-second_apron)", background: "color-mix(in srgb, var(--tier-second_apron) 8%, transparent)" }}>
                          <span className="line-through decoration-[1.5px]">{`’${h.year - 2000} ${h.round === 1 ? "1st" : "2nd"} · ${kindTxt}`}</span> · forfeited
                        </span>
                      );
                    const color = h.kind === "swap_right" ? "var(--tier-taxpayer)" : h.kind === "conditional" ? "var(--muted)" : "var(--tier-below_cap)";
                    return chip(color, `’${h.year - 2000} ${h.round === 1 ? "1st" : "2nd"} · ${kindTxt}`, h.note, `h${i}`);
                  })}
                  {acquired.map((p, i) =>
                    chip("var(--tier-below_cap)", `’${p.year - 2000} ${p.round === 1 ? "1st" : "2nd"} · from ${p.origin}`, `Acquired from ${p.origin} in your staged moves`, `sess-in${i}`),
                  )}
                  {swapsForTeam.map((s, i) =>
                    chip("var(--tier-taxpayer)", `’${s.year - 2000} ${s.round === 1 ? "1st" : "2nd"} swap w/ ${s.favoredTo === id ? s.otherTeam : s.favoredTo}`, `Swap right from your staged moves (${s.favoredTo === id ? "you take the more favorable pick" : "counterparty takes the more favorable pick"})`, `sess-swap${i}`),
                  )}
                  {!visibleHoldings.length && !acquired.length && !swapsForTeam.length && <span className="text-[10px] text-[var(--muted)]">None</span>}
                </div>
                <details className="text-[11px]">
                  <summary className="cursor-pointer text-[var(--muted)]">Full ledger — {picks.incoming.length} in, {picks.outgoing.length} out</summary>
                  <div className="mt-1.5 max-h-[22vh] space-y-1 overflow-y-auto">
                    {picks.incoming.map((p, i) => (<div key={`in${i}`} className="text-[var(--muted)]"><span className="text-[var(--tier-below_cap)]">in</span> <span className="text-[var(--text)]">{p.year}</span> — {p.headline.replace(/^\d{4}\s+/i, "")}</div>))}
                    {picks.outgoing.map((p, i) => (<div key={`out${i}`} className="text-[var(--muted)]"><span className="text-[var(--tier-second_apron)]">out</span> <span className="text-[var(--text)]">{p.year}</span> — {p.headline.replace(/^\d{4}\s+/i, "")}</div>))}
                  </div>
                </details>
              </>
            );
          })()}
        </div>
      </div>

      <FilingSign team={id} />
    </div>
  );
}

function salaryOf(c: { years: { leagueYear: string; salary: number }[] }): number {
  return c.years.find((y) => y.leagueYear === "2026-27")?.salary ?? 0;
}
