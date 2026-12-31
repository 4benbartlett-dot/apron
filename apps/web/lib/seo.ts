import { spendingPower, classifyTier, apronTeamSalary, shortDate, type ApronTier } from "@apron/cba-engine";
import { TRADE_EXCEPTIONS, DRAFT_PICKS } from "@apron/data";
import {
  BASE_CONTRACTS,
  BI_ANNUAL_BARRED,
  C,
  TEAM_IDS,
  teamMeta,
  teamNickname,
  currentSalary,
  feedStateOf,
  consumedFor,
  tpeLedger,
  freeAgentsOf,
  holdsByTeam, leagueData, exceptionClock, mechanismReach, hardCapOrdinal,
  rosterOf, YEAR, PICK_YEARS, taxpayerMidLevelUses,
} from "@/lib/league";
import { buyoutMarket } from "@/lib/buyout";
import { GLOSSARY, type TermKey } from "@/lib/glossary";
import { fmtM, fmtFull, listed } from "@/lib/format";

/* ----------------------------- shared helpers ---------------------------- */

export const SITE = "https://overtheapron.com";

const cappedTeams = () =>
  TEAM_IDS.filter((t) => Number.isFinite(feedStateOf(t).hardCap)).map((t) => ({
    team: t,
    name: teamMeta(t).name,
    source: feedStateOf(t).hardCapSource,
  }));

const biggestTpes = (n: number) =>
  [...TRADE_EXCEPTIONS]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, n)
    .map((x) => ({ team: x.team, player: x.player, amount: x.amount, expires: x.expires }));

/** A team and where its apron salary puts it. */
export interface TeamLine {
  id: string;
  name: string;
  apron: number;
  tier: ApronTier;
}

/** All thirty, the biggest payroll first. */
export const teamLines = (): TeamLine[] => {
  const data = leagueData(BASE_CONTRACTS);
  return TEAM_IDS.map((id) => {
    const apron = apronTeamSalary(data, id, C);
    return { id, name: teamMeta(id).name, apron, tier: classifyTier(apron, C) };
  }).sort((a, b) => b.apron - a.apron);
};

/** The minimum scale, every step of it. */
export const minimumScale = () =>
  Object.keys(C.minimumSalaries)
    .map(Number)
    .sort((a, b) => a - b)
    .map((y) => ({
      label: `${y === 10 ? "10+" : y} year${y === 1 ? "" : "s"} of service`,
      value: fmtFull(C.minimumSalaries[y]!),
    }));

/** Who is over the second apron today, and who is nearest to it. */
const secondApronNow = () => {
  const all = teamLines();
  const over = all.filter((t) => t.tier === "second_apron");
  const next = all.filter((t) => t.tier !== "second_apron").slice(0, 3);
  const count = ["No team is", "One team is"][over.length] ?? `${over.length} teams are`;
  const short = (t: TeamLine) => `the ${teamNickname(t.id)}`;
  return {
    count,
    over,
    names: listed(over.map(short)),
    lead: `${count} over the ${YEAR} second apron of ${fmtFull(C.secondApron)}${
      over.length ? `: ${listed(over.map((t) => `${short(t)} at ${fmtM(t.apron)}`))}` : ""
    }. The nearest below it are ${listed(next.map((t) => `${short(t)} (${fmtM(C.secondApron - t.apron)} under)`))}.`,
  };
};

/* ------------------------------- /terms data ----------------------------- */

export interface TermSection {
  heading: string;
  /** Plain paragraphs; rows renders as a small data table. */
  body?: string[];
  rows?: { label: string; value: string }[];
}

export interface SeoTerm {
  slug: string;
  key: TermKey;
  /** The search phrasing: "What is the first apron?" */
  question: string;
  metaTitle: string;
  metaDescription: string;
  /** What most people searching the term want first, when that is a fact about
   * today and not the definition. Printed above it. */
  lead?: { text: string; href: string; label: string };
  sections: TermSection[];
  faq: { q: string; a: string }[];
  related: string[];
}

const lines = (): TermSection => ({
  heading: "The 2026-27 lines",
  rows: [
    { label: "Salary cap", value: fmtFull(C.salaryCap) },
    { label: "Luxury tax", value: fmtFull(C.luxuryTaxLine) },
    { label: "First apron", value: fmtFull(C.firstApron) },
    { label: "Second apron", value: fmtFull(C.secondApron) },
  ],
});

const usedItThisJuly = (matcher: (src: string) => boolean, label: string): TermSection => {
  const teams = cappedTeams().filter((t) => t.source && matcher(t.source));
  return {
    heading: `Who used it this July`,
    body: teams.length
      ? [
          `Current 2026 offseason data: ${teams
            .map((t) => `the ${teamNickname(t.team)} (${t.source})`)
            .join("; ")}. Each of those teams is hard-capped at the first apron of ${fmtM(C.firstApron)} for the rest of the season.`,
        ]
      : [`No team has used the ${label} yet this offseason.`],
  };
};

export const SEO_TERMS: SeoTerm[] = [
  {
    slug: "first-apron",
    key: "first_apron",
    question: "What is the first apron?",
    metaTitle: `First Apron Explained — ${fmtM(C.firstApron)} in 2026-27 | NBA CBA`,
    metaDescription: `The NBA first apron for 2026-27 is ${fmtFull(C.firstApron)}. What it restricts, which moves hard-cap a team at it, and the teams currently capped there in the data.`,
    sections: [
      lines(),
      {
        heading: "Teams hard-capped at the first apron right now",
        body: [
          `As of the real July 2026 moves, ${cappedTeams().length} teams are hard-capped at the first apron: ${cappedTeams()
            .map((t) => `${teamNickname(t.team)}${t.source ? ` (${t.source})` : ""}`)
            .join(", ")}.`,
          "A hard cap isn't a penalty — it's the price of a tool. Use the full mid-level, the bi-annual exception, acquire a player by sign-and-trade, use expanded trade matching, or sign a waived player whose prior contract topped the mid-level, and the first apron becomes a wall you cannot cross for any reason, all season.",
        ],
      },
    ],
    faq: [
      {
        q: "What can't a team over the first apron do?",
        a: "No sign-and-trade acquisitions, no expanded salary matching in trades (100% only if they remain above the line), no regular-season waiver-market signings when the terminated contract was above the NT-MLE, and no using a pre-existing traded-player exception.",
      },
      {
        q: "What hard-caps a team at the first apron?",
        a: "Using the non-taxpayer mid-level (past its taxpayer portion in dollars or years), the bi-annual exception, expanded salary matching, acquiring a player via sign-and-trade, signing a waived player whose prior contract topped the mid-level, or absorbing salary into a pre-existing traded-player exception.",
      },
    ],
    related: ["second-apron", "hard-cap", "mid-level-exception", "salary-matching"],
  },
  {
    slug: "second-apron",
    key: "second_apron",
    question: "What is the second apron?",
    metaTitle: `NBA Second Apron ${YEAR}: The ${fmtM(C.secondApron)} Line and Who Is Over It`,
    metaDescription: `${secondApronNow().count} over the ${YEAR} NBA second apron of ${fmtFull(C.secondApron)}${secondApronNow().over.length ? `: ${secondApronNow().names}` : ""}. What that rules out: combining salaries in a trade, sending cash, any mid-level.`,
    lead: {
      text: secondApronNow().lead,
      href: "/blog/nba-teams-over-the-apron-2026-27",
      label: "All 30 payrolls against both aprons",
    },
    sections: [
      lines(),
      {
        heading: "The restriction list",
        body: [
          "Second-apron teams cannot aggregate salaries in a trade (no combining two contracts to match one bigger one), cannot send cash in any trade, cannot use any mid-level exception, cannot sign a waived player whose prior contract topped the mid-level, and their own first-round pick seven drafts out is frozen — repeat offenders see it moved to the end of the round.",
          "This is why star-heavy rosters shed role players: crossing the second apron closes off several ordinary team-building tools.",
        ],
      },
    ],
    faq: [
      {
        q: "Can a second-apron team trade at all?",
        a: "Yes — but only one-for-one style deals taking back no more salary than they send out (100% matching), with no aggregation and no cash sweeteners.",
      },
      {
        q: "Which pick gets frozen?",
        a: "The team's own first-round pick in the first draft after the seventh following season — for example, 2024-25 second-apron status freezes the 2032 first. Stay over the second apron in at least two of the next four seasons and that frozen pick drops to the end of the first round.",
      },
    ],
    related: ["first-apron", "salary-matching", "hard-cap", "traded-player-exception"],
  },
  {
    slug: "salary-matching",
    key: "matching",
    question: "How does NBA salary matching work?",
    metaTitle: "NBA Salary Matching Rules 2026-27 — Trade Math | Over the Apron",
    metaDescription: `The 2026-27 trade-matching bands: 200% + $250k, outgoing + ${fmtFull(C.tradeMatch.escalatedFlatAddOn)}, 125% + $250k, and dollar-for-dollar apron matching.`,
    sections: [
      {
        heading: "The 2026-27 matching bands",
        rows: [
          { label: "Small salaries (expanded)", value: "200% of outgoing + $250,000" },
          { label: "Mid salaries (expanded)", value: `Outgoing + ${fmtFull(C.tradeMatch.escalatedFlatAddOn)}` },
          { label: "Large salaries (expanded)", value: "125% of outgoing + $250,000" },
          { label: "First-apron teams", value: "100% of outgoing — dollar-for-dollar" },
          { label: "Second-apron teams", value: "100% of outgoing (no aggregation, no cash)" },
        ],
      },
      {
        heading: `Why ${fmtFull(C.tradeMatch.escalatedFlatAddOn)}?`,
        body: [
          `The CBA wrote the middle band as outgoing + $7.5M in 2023 dollars, escalating with cap growth (Art. VII §6(j)). With the 2026-27 cap at ${fmtFull(C.salaryCap)}, that comes to ${fmtFull(C.tradeMatch.escalatedFlatAddOn)}.`,
        ],
      },
    ],
    faq: [
      {
        q: "Does using expanded matching have a cost?",
        a: "Yes — taking back more salary than you send by using the expanded trade-matching rules hard-caps the team at the first apron for the rest of the season.",
      },
      {
        q: "Does a team have to match all its players as one group?",
        a: "No. A team that finishes under the first apron can match them in parts, each part on its own. The Clippers did on Dec 16, 2026: Kris Dunn for Zeke Nnaji, and Derrick Jones Jr. and Rui Hachimura for Aaron Gordon. Added together, their three players could not have brought both back.",
      },
      {
        q: "What is aggregation?",
        a: "Combining multiple outgoing contracts into one matching calculation. Second-apron teams can't do it at all, and recently acquired players sometimes can't be aggregated for two months.",
      },
    ],
    related: ["traded-player-exception", "first-apron", "second-apron", "hard-cap"],
  },
  {
    slug: "traded-player-exception",
    key: "tpe",
    question: "What is a traded-player exception (TPE)?",
    metaTitle: "Traded-Player Exceptions (TPE) Explained — Active NBA TPEs",
    metaDescription:
      "What a TPE is, how one is created, the first-apron catch on using one — plus the biggest active NBA trade exceptions right now.",
    sections: [
      {
        heading: "The biggest active TPEs",
        rows: biggestTpes(6).map((x) => ({
          label: `${x.team} — ${x.player}`,
          value: `${fmtM(x.amount)} · expires ${x.expires}`,
        })),
      },
      {
        heading: "The first-apron catch",
        body: [
          "A pre-existing TPE (one created in an earlier transaction window) cannot be used if it would leave the team above the first apron — and using one hard-caps the team there for the season. A TPE created earlier in the same offseason is exempt from that particular trap.",
          "When a trade needs one, your traded-player exceptions are there to absorb the incoming salary — with any apron cost shown on the receipt.",
        ],
      },
    ],
    faq: [
      {
        q: "How is a TPE created?",
        a: "Trade a player away while taking back less salary than he makes and the difference becomes a credit — usable for up to a year to absorb an incoming player without salary matching.",
      },
      {
        q: "Can TPEs be combined?",
        a: "No. Each exception absorbs players one at a time up to its amount; you can't stack two TPEs on one incoming salary.",
      },
    ],
    related: ["salary-matching", "first-apron", "hard-cap"],
  },
  {
    slug: "stepien-rule",
    key: "picks",
    question: "What is the Stepien rule?",
    metaTitle: "The Stepien Rule Explained — NBA First-Round Pick Trading Limits",
    metaDescription:
      "Why NBA teams can't trade first-round picks in consecutive future drafts, how protections and swaps count, with real 2026 examples.",
    sections: [
      {
        heading: "How it actually bites",
        body: [
          "The rule: a team may never leave itself without a first-round pick in consecutive future drafts. The subtlety: picks you already owe count against you. If your 2030 first is owed to another team — even protected — trading your 2031 first leaves 2030 and 2031 both uncovered, and the deal is dead. The offending pick is the one you just added, not the one that left years ago.",
          "If a pick you already owe would break the Stepien rule, Over the Apron names it.",
        ],
      },
    ],
    faq: [
      {
        q: "Do protected picks count as covered?",
        a: "No — a protected pick might not convey, so the league treats that year as uncovered for Stepien purposes.",
      },
      {
        q: "Do pick swaps count?",
        a: "A swap still leaves you with a first-round pick that year (just possibly a worse one), so swap years remain covered.",
      },
    ],
    related: ["traded-player-exception", "salary-matching"],
  },
  {
    slug: "mid-level-exception",
    key: "ntmle",
    question: "What is the mid-level exception (MLE)?",
    metaTitle: `Mid-Level Exception 2026-27 — ${fmtM(C.nonTaxpayerMLE)} Non-Taxpayer MLE | NBA CBA`,
    metaDescription: `The 2026-27 non-taxpayer MLE is ${fmtFull(C.nonTaxpayerMLE)}. Who can use it, the first-apron hard cap it triggers, and current July usage in the data.`,
    sections: [
      {
        heading: "The 2026-27 exception amounts",
        rows: [
          { label: "Non-taxpayer MLE", value: `${fmtFull(C.nonTaxpayerMLE)} · up to 4 years` },
          { label: "Taxpayer MLE", value: `${fmtFull(C.taxpayerMLE)} · up to 2 years` },
          { label: "Room MLE", value: `${fmtFull(C.roomMLE)} · up to 3 years` },
          { label: "Bi-annual exception", value: `${fmtFull(C.biAnnualException)} · up to 2 years` },
        ],
      },
      usedItThisJuly((src) => /NT-MLE/i.test(src), "non-taxpayer MLE"),
      {
        heading: "What the taxpayer mid-level costs",
        body: [
          `Signing a player with the taxpayer MLE caps the team at the second apron, ${fmtM(C.secondApron)}, and closes off every move the first apron controls for the rest of the season, even for a team under that line (Art. VII §2(e)(2)(iii)(B)): the full MLE, the bi-annual, a sign-and-trade for another team's free agent, taking back more than 100% plus $250,000 in a trade, and signing a player released this season from a contract above ${fmtM(C.nonTaxpayerMLE)}.`,
        ],
        rows: Object.entries(taxpayerMidLevelUses()).map(([t, u]) => ({ label: teamMeta(t).name, value: `${u.player ?? "used"} · ${shortDate(u.on)}` })),
      },
    ],
    faq: [
      {
        q: "Can a team that used the taxpayer MLE sign a bought-out player?",
        a: `Only one whose old contract paid ${fmtM(C.nonTaxpayerMLE)} or less this season. A player released during the season from a bigger contract is closed to it, whatever its payroll.`,
      },
      {
        q: "Does using the MLE hard-cap a team?",
        a: `Using more than the taxpayer-MLE portion of the non-taxpayer MLE hard-caps the team at the first apron (${fmtM(C.firstApron)}) for the rest of the season.`,
      },
      {
        q: "Can a team that used cap room also use the MLE?",
        a: "No — operating as a cap-room team forfeits the non-taxpayer MLE, taxpayer MLE, and bi-annual exception for that year. Room teams get the smaller Room MLE instead.",
      },
    ],
    related: ["room-mid-level-exception", "bi-annual-exception", "first-apron", "cap-space"],
  },
  {
    slug: "room-mid-level-exception",
    key: "room_mle",
    question: "What is the room mid-level exception?",
    metaTitle: `Room MLE 2026-27 — ${fmtM(C.roomMLE)} | NBA CBA`,
    metaDescription: `The 2026-27 room mid-level exception is ${fmtFull(C.roomMLE)}: the tool cap-space teams get after spending their room.`,
    sections: [
      {
        heading: "How it works",
        body: [
          `A team that uses cap room gives up the regular MLEs and bi-annual exception — in exchange it can sign one or more players using the Room MLE (${fmtFull(C.roomMLE)} in 2026-27, up to 3 years) even after its cap space is gone.`,
          "The Lakers did exactly this in July: cap room first, then a Room MLE signing.",
        ],
      },
    ],
    faq: [
      {
        q: "Does the Room MLE hard-cap a team?",
        a: "No — the Room MLE is one of the few exceptions with no apron hard cap attached.",
      },
    ],
    related: ["mid-level-exception", "cap-space", "bi-annual-exception"],
  },
  {
    slug: "bi-annual-exception",
    key: "bae",
    question: "What is the bi-annual exception (BAE)?",
    metaTitle: `Bi-Annual Exception 2026-27 — ${fmtM(C.biAnnualException)} | NBA CBA`,
    metaDescription: `The 2026-27 BAE is ${fmtFull(C.biAnnualException)}. Who can use it, the every-other-year limit, and the first-apron hard cap it triggers.`,
    sections: [
      usedItThisJuly((src) => /BAE/i.test(src), "bi-annual exception"),
    ],
    faq: [
      {
        q: "Why 'bi-annual'?",
        a: "A team that uses it can't use it again the following season — it's available at most every other year.",
      },
      {
        q: "Which teams can't use the bi-annual exception in 2026-27?",
        a: `The ${listed(BI_ANNUAL_BARRED.map((u) => `${teamNickname(u.team)} (${u.player})`))} used theirs in ${BI_ANNUAL_BARRED[0]?.leagueYear}, so they have none this season (Art. VII §6(d)(3)). Teams that used cap room, and teams over the first apron, can't use it either.`,
      },
      {
        q: "Does the BAE hard-cap a team?",
        a: `Yes — any use hard-caps the team at the first apron (${fmtM(C.firstApron)}) for the rest of the season.`,
      },
    ],
    related: ["mid-level-exception", "first-apron", "hard-cap"],
  },
  {
    slug: "bird-rights",
    key: "bird",
    question: "What are Bird rights?",
    metaTitle: "Bird Rights Explained — Full, Early, and Non-Bird | NBA CBA 2026-27",
    metaDescription:
      "How Bird, Early Bird, and Non-Bird rights let NBA teams re-sign their own free agents over the cap — and the raise limits on each.",
    sections: [
      {
        heading: "The three tiers",
        rows: [
          { label: "Full Bird (3 seasons)", value: "Up to the max, 8% raises, 5 years" },
          { label: "Early Bird (2 seasons)", value: "175% of prior salary or 105% of average salary, 2–4 years" },
          { label: "Non-Bird (1 season)", value: "120% of prior salary, 4 years" },
        ],
      },
      {
        heading: "Where it decides real deals",
        body: [
          "Bird rights are why a capped-out team can hand its own star a max. They're also a constraint: when a player's Non-Bird 120% raise falls short of his market, the team may need cap room or an exception instead.",
        ],
      },
    ],
    faq: [
      {
        q: "Do Bird rights travel in a trade?",
        a: "Yes — a traded player carries his Bird clock to the new team, which can then re-sign him over the cap.",
      },
      {
        q: "What's a Bird cap hold?",
        a: "Until re-signed or renounced, a free agent's Bird rights occupy cap room as a hold, so teams can't double-spend the same space.",
      },
    ],
    related: ["cap-hold", "cap-space", "minimum-contract"],
  },
  {
    slug: "cap-space",
    key: "cap_room",
    question: "How does NBA cap space work?",
    metaTitle: `NBA Cap Space 2026-27 — ${fmtM(C.salaryCap)} Cap, Holds & Renouncing`,
    metaDescription: `The 2026-27 cap is ${fmtFull(C.salaryCap)}. How cap holds shrink usable room, what renouncing costs, and what room teams give up.`,
    sections: [
      lines(),
      {
        heading: "The part everyone forgets",
        body: [
          "Cap space isn't cap minus payroll — unrenounced free agents sit on the books as cap holds. To spend room you renounce the holds, which surrenders those players' Bird rights. And once a team uses room, it forfeits the regular MLEs and bi-annual exception for the year, keeping only the smaller Room MLE.",
        ],
      },
    ],
    faq: [
      {
        q: "What did room cost the Lakers in July 2026?",
        a: "Operating as a room team meant renouncing LeBron James' hold and losing the non-taxpayer MLE and BAE for the season — your offseason starts with all of that already applied.",
      },
    ],
    related: ["cap-hold", "room-mid-level-exception", "bird-rights"],
  },
  {
    slug: "hard-cap",
    key: "hard_cap",
    question: "What triggers an NBA hard cap?",
    metaTitle: "NBA Hard Caps Explained — Triggers and Current Capped Teams",
    metaDescription:
      "The NBA has no permanent hard cap — teams create their own. The main triggers, both apron lines, and teams currently hard-capped in the data.",
    sections: [
      {
        heading: "First-apron triggers",
        body: [
          "Using more than the taxpayer portion of the non-taxpayer MLE, using the bi-annual exception, acquiring a player via sign-and-trade, signing a waived player whose prior contract topped the mid-level, taking back more than 100% in a trade through expanded matching, or using a pre-existing traded-player exception.",
        ],
      },
      {
        heading: "Second-apron triggers",
        body: [
          "Using the taxpayer MLE, acquiring a player with aggregated trade matching while landing at or below the second apron, sending cash in a trade while landing at or below the second apron, or using a traded-player exception for a sign-and-traded contract hard-caps the team at the second apron.",
        ],
      },
      {
        heading: `Hard-capped teams right now (${cappedTeams().length})`,
        rows: cappedTeams().map((t) => ({
          label: t.name,
          value: t.source ?? "real July move",
        })),
      },
    ],
    faq: [
      {
        q: "Can a hard cap be removed?",
        a: "No. Once triggered it binds for the entire league year — the only relief is shedding salary to fit under it.",
      },
    ],
    related: ["first-apron", "second-apron", "mid-level-exception", "salary-matching"],
  },
  {
    slug: "cap-hold",
    key: "cap_hold",
    question: "What is a cap hold?",
    metaTitle: "NBA Cap Holds Explained — Why Teams Have Less Room Than You Think",
    metaDescription:
      "Free-agent cap holds, what they're worth, why they exist, and how renouncing them trades Bird rights for room.",
    sections: [
      {
        heading: "Why holds exist",
        body: [
          "Without holds, a team could spend all its cap room on outside free agents and then re-sign its own stars with Bird rights — double-spending the same space. The hold reserves a placeholder charge (a multiple of last salary) for an unrenounced free agent until he signs or is renounced.",
          "One subtlety worth knowing: holds count against CAP room, but not against APRON calculations — hard caps are tested against signed salary only.",
        ],
      },
    ],
    faq: [
      {
        q: "How big is a cap hold?",
        a: "A multiple of the player's previous salary based on Bird tier and salary size — from 120% up to 300% for cheap deals, capped at the max salary.",
      },
    ],
    related: ["cap-space", "bird-rights", "first-apron"],
  },
  {
    slug: "minimum-contract",
    key: "minimum",
    question: "How much is an NBA minimum contract?",
    metaTitle: "NBA Minimum Salaries 2026-27 — Scale by Years of Service",
    metaDescription: `The ${YEAR} NBA minimum salary runs from ${fmtFull(C.minimumSalaries[0]!)} for a rookie to ${fmtFull(C.minimumSalaries[10]!)} for a veteran of 10 or more years. The full scale, year by year.`,
    lead: {
      text: `In ${YEAR} a rookie on the minimum makes ${fmtFull(C.minimumSalaries[0]!)}. A player with 10 or more years of service makes ${fmtFull(C.minimumSalaries[10]!)}.`,
      href: "/blog/nba-salary-cap-2026-27",
      label: `Every ${YEAR} cap figure`,
    },
    sections: [
      {
        heading: "The 2026-27 minimum scale",
        rows: minimumScale(),
      },
      {
        heading: "The deemed-minimum quirk",
        body: [
          `A veteran with 3+ years of service signing a one-year minimum only charges the team the 2-YOS figure (${fmtFull(C.minimumSalaries[2] ?? 0)}) — the league reimburses the rest, so aging vets aren't priced out of jobs. Those contracts are booked at the deemed charge automatically.`,
        ],
      },
    ],
    faq: [
      {
        q: `What is the NBA league minimum for ${YEAR}?`,
        a: `${fmtFull(C.minimumSalaries[0]!)} for a player with no years of service. It rises with each year, to ${fmtFull(C.minimumSalaries[10]!)} at 10 or more.`,
      },
      {
        q: "How much does a veteran on the minimum count against the cap?",
        a: `On a one-year deal, a player with 3 or more years of service counts ${fmtFull(C.minimumSalaries[2]!)}, the figure for 2 years. The league pays his team the rest.`,
      },
      {
        q: "Can hard-capped teams sign minimums?",
        a: "Yes — the minimum exception remains available regardless of cap, tax, or apron status.",
      },
    ],
    related: ["mid-level-exception", "cap-space"],
  },
];

export const termBySlug = (slug: string) => SEO_TERMS.find((t) => t.slug === slug);

export const glossaryFor = (t: SeoTerm) => GLOSSARY[t.key];

/* ------------------------------- /teams data ----------------------------- */

export const teamSlug = (id: string) => teamNickname(id).toLowerCase().replace(/\s+/g, "-");

export const teamIdFromSlug = (slug: string) =>
  TEAM_IDS.find((t) => teamSlug(t) === slug.toLowerCase());

export interface TeamSeo {
  id: string;
  name: string;
  nickname: string;
  committed: number;
  tier: ReturnType<typeof classifyTier>;
  hardCap: number;
  hardCapSource?: string;
  roomTeam: boolean;
  mechanisms: { label: string; maxSalary: number }[];
  tpes: { label: string; amount: number }[];
  topContracts: { name: string; salary: number }[];
  holds: number;
  faCount: number;
  owesFirsts: number;
  extraFirsts: number;
  faq: { q: string; a: string }[];
}

/** Row D for one team, in a sentence or two (Art. VII §2(e)(4)). */
function buyoutAnswer(id: string, nickname: string): string {
  const m = buyoutMarket();
  const big = `released this season from a contract above ${fmtM(C.nonTaxpayerMLE)}`;
  const used = m.usedTaxpayer.find((t) => t.team === id);
  if (used) return `Not one ${big}. The ${nickname} signed ${used.player} with the taxpayer MLE, which rules that out for the season whatever their payroll. A player whose old contract paid less is open to them.`;
  const shut = [...m.over, ...m.tight].find((t) => t.team === id);
  if (shut)
    return `Not one ${big}. Only a team that stays under the first apron can, and the ${nickname} are ${shut.room < 0 ? `${fmtM(-shut.room)} over it` : `${fmtM(shut.room)} under it, less than a minimum contract costs`}.`;
  const t = m.can.find((x) => x.team === id)!;
  return `Yes, ${t.offer ? `for up to ${fmtM(t.offer)} this season` : "on a minimum contract"}${t.rosterFull ? ", once they open a roster spot" : ""}. If he was ${big}, signing him caps the ${nickname} at the first apron, ${fmtM(C.firstApron)}, for the rest of the season.`;
}

export function teamSeo(id: string): TeamSeo {
  const name = teamMeta(id).name;
  const nickname = teamNickname(id);
  const committed = BASE_CONTRACTS.filter((c) => c.teamId === id).reduce(
    (n, c) => n + currentSalary(c),
    0,
  );
  const feed = feedStateOf(id);
  const fas = freeAgentsOf(BASE_CONTRACTS).filter(
    (f) => f.priorTeam === id && !feed.forcedRenounced.has(f.playerName.toLowerCase()),
  );
  // Holds must skip feed-forced renounces (same rule as the live board) —
  // unfiltered holds sank BKN's real cap room and inflated LAL's by ~$78M.
  const holds = fas.reduce((n, f) => n + f.hold, 0);
  const apron = apronTeamSalary(leagueData(BASE_CONTRACTS), id, C);
  const power = spendingPower(committed + holds, C, {
    apronSalary: apron,
    roomTeam: feed.roomTeam,
    ...exceptionClock([], id),
  });
  // Clamp every advertised amount by the team's live hard cap and by the
  // apron the mechanism itself would freeze — the exact clamp the board and
  // the sign drawer apply, so no SEO page can advertise money the engine
  // would refuse (e.g. "NT-MLE up to $15.0M" for a team $10M under its cap).
  const capLine = (m: Parameters<typeof mechanismReach>[0]) => mechanismReach(m, apron, feed.hardCap);
  const tier = classifyTier(apron, C);
  const tpes = (tpeLedger([])[id] ?? []).map((s) => ({ label: s.label, amount: s.amount }));
  const topContracts = BASE_CONTRACTS.filter((c) => c.teamId === id && !c.deadMoney)
    .map((c) => ({ name: c.playerName, salary: currentSalary(c) }))
    .filter((c) => c.salary > 0)
    .sort((a, b) => b.salary - a.salary)
    .slice(0, 8);
  const picks = DRAFT_PICKS[id] ?? { incoming: [], outgoing: [] };
  const isFirst = (h: string) => /first round|1st round/i.test(h);
  const owesFirsts = picks.outgoing.filter((p) => isFirst(p.headline)).length;
  const extraFirsts = picks.incoming.filter((p) => isFirst(p.headline)).length;

  const mle = power.mechanisms.find((m) => m.id === "ntmle");
  const usedTaxpayer = taxpayerMidLevelUses()[id];
  const overFirst = committed > C.firstApron;
  const overSecond = committed > C.secondApron;
  const capped = Number.isFinite(feed.hardCap);

  const faq: { q: string; a: string }[] = [
    {
      q: `Can the ${nickname} use the mid-level exception?`,
      a: feed.roomTeam
        ? `No — the ${nickname} operated as a cap-room team this July, which forfeits the non-taxpayer MLE and bi-annual exception for the season.${power.mechanisms.some((m) => m.id === "room_mle") ? " They keep the smaller Room MLE." : " Their Room MLE is already spent, leaving minimum contracts only."}`
        : usedTaxpayer
          ? `Not the full one. The ${nickname} signed ${usedTaxpayer.player ?? "a player"} with the taxpayer MLE on ${shortDate(usedTaxpayer.on)}, and a team that has used it can't use the full MLE or the bi-annual that season (Art. VII §2(e)(2)(iii)(B)).`
        : mle
          ? capLine(mle) >= C.minimumSalaries[0]!
            ? `Yes — ${fmtM(capLine(mle))} of the non-taxpayer MLE fits under their ceiling${feed.hardCap <= C.firstApron ? ` (hard-capped by ${feed.hardCapSource})` : ", though using it hard-caps them at the first apron"}.`
            : `On paper. The ${fmtFull(capLine(mle))} they have left of it${capped ? ` under their hard cap (${fmtM(feed.hardCap)}, from ${feed.hardCapSource ?? "their July moves"})` : ""} is less than a minimum contract.`
          : `Not the full one — at ${fmtM(committed)} in salary they're limited to ${overFirst ? "the taxpayer MLE at most" : "whatever portion survives their apron position"}.`,
    },
    {
      q: `Can the ${nickname} aggregate salaries in a trade?`,
      a: overSecond
        ? `No — they're over the second apron (${fmtM(C.secondApron)}), which bars aggregation entirely.`
        : `Yes — they're below the second apron, so they can combine outgoing contracts to match a bigger incoming salary${overFirst ? ", though being over the first apron limits matching to dollar-for-dollar" : usedTaxpayer ? ", though having used the taxpayer MLE they can take back only what they send plus $250,000" : ""}.`,
    },
    {
      q: `Are the ${nickname} hard-capped?`,
      a: capped
        ? `Yes — at the ${hardCapOrdinal(feed.hardCap)} apron (${fmtM(feed.hardCap)}) for the rest of the season, triggered by ${feed.hardCapSource ?? "their July moves"}. Later moves are checked against that line.`
        : `Not yet — but using the full MLE, the BAE, expanded matching, a sign-and-trade acquisition, or signing a waived player whose prior contract topped the mid-level would freeze the first apron (${fmtM(C.firstApron)}) as their ceiling; the taxpayer mid-level, combining salaries in a trade, or sending cash can freeze the second apron.`,
    },
    {
      q: `Can the ${nickname} sign a player bought out of a big contract?`,
      a: buyoutAnswer(id, nickname),
    },
    {
      q: `Can the ${nickname} trade a first-round pick?`,
      a:
        owesFirsts > 0
          ? `Carefully — they already owe ${owesFirsts} future first${owesFirsts > 1 ? "s" : ""}, and the Stepien rule bars leaving consecutive future drafts uncovered. The board tracks the current obligations and names the pick that would break the rule.`
          : `Yes — they control their own future firsts${extraFirsts ? ` plus ${extraFirsts} incoming` : ""}, subject to the Stepien rule's ban on trading firsts in consecutive future drafts.`,
    },
  ];

  return {
    id,
    name,
    nickname,
    committed,
    tier,
    hardCap: feed.hardCap,
    hardCapSource: feed.hardCapSource,
    roomTeam: feed.roomTeam,
    mechanisms: power.mechanisms.map((m) => ({ label: m.label, maxSalary: capLine(m) })).filter((m) => m.maxSalary > 0),
    tpes,
    topContracts,
    holds,
    faCount: fas.length,
    owesFirsts,
    extraFirsts,
    faq,
  };
}

/* ------------------------- the team cap-sheet page ------------------------ */
//
// /team/BOS is a client page (it reads the visitor's session), and a client
// page can't export metadata. With none of its own, every one of the thirty
// inherited the homepage's title and description, which is what Bing's
// "too many pages with identical titles" was counting. The layout beside the
// page calls this.

/** The title and description for a team's cap-sheet page, from today's data. */
export function teamSheetMeta(id: string): { title: string; description: string; canonical: string } {
  const name = teamMeta(id).name;
  const committed = BASE_CONTRACTS.filter((c) => c.teamId === id).reduce((n, c) => n + currentSalary(c), 0);
  const contracts = rosterOf(BASE_CONTRACTS, id).length;
  const cap = feedStateOf(id).hardCap;
  const capped = Number.isFinite(cap) ? `, hard-capped at the ${hardCapOrdinal(cap)} apron` : "";
  return {
    title: `${name} Cap Sheet ${YEAR}: Contracts and Draft Picks`,
    description: `${name} ${YEAR} cap sheet: ${fmtM(committed)} in salary across ${contracts} contracts${capped}. Every contract, the depth chart, what the team can still spend, and its draft picks through ${PICK_YEARS[PICK_YEARS.length - 1]}.`,
    canonical: `${SITE}/team/${id}`,
  };
}
