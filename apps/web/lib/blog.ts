import { shortDate, teamSalary, type ApronTier } from "@apron/cba-engine";
import { CAP_PROJECTION, DATA_AS_OF, scaledToCap } from "@apron/data";
import {
  BASE_CONTRACTS,
  C,
  TEAM_IDS,
  freeAgentsOf,
  YEAR,
  byNickname,
  feedStateOf,
  leagueData,
  teamMeta,
  teamNickname,
  tpeLedger,
  type TpeSlot, hardCapLevelOf,
} from "@/lib/league";
import { minimumScale, teamLines, type TeamLine, type TermSection } from "@/lib/seo";
import { TIER_LABEL, fmtM, fmtFull } from "@/lib/format";
import { buyoutMarket, greenCase } from "@/lib/buyout";
import { signingBars } from "@/lib/released";

/* ---------------------------------------------------------------------------
 * /blog — long-form answers to the questions people actually ask about the
 * cap ("which teams are over the second apron?", "does this trade work?").
 *
 * Written for search engines and AI answer engines alike: every post opens
 * with a one-paragraph direct answer, carries its numbers from the same
 * engine constants and league data the board uses (so a data refresh updates
 * the posts too), and ends in an FAQ that's mirrored into FAQPage JSON-LD.
 * ------------------------------------------------------------------------- */

export interface BlogPost {
  slug: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  /** One-line subtitle under the headline and on the index card. */
  dek: string;
  /** The direct answer, first thing on the page — what an answer engine quotes. */
  answer: string;
  published: string;
  /** Data posts move with every refresh; explainers move when the rules do. */
  updated: string;
  sections: TermSection[];
  faq: { q: string; a: string }[];
  /** Internal links: terms, team pages, the board. */
  related: { href: string; label: string }[];
}

const AUTHOR = "Ben Bartlett";
export const BLOG_AUTHOR = AUTHOR;

/* ------------------------------ data helpers ----------------------------- */

const inTier = (tier: ApronTier) => teamLines().filter((t) => t.tier === tier);

const nicknames = (ts: { id: string }[]) =>
  ts.length ? ts.map((t) => teamNickname(t.id)).join(", ") : "none";

const cappedTeams = () =>
  TEAM_IDS.filter((t) => Number.isFinite(feedStateOf(t).hardCap))
    .sort(byNickname)
    .map((t) => ({ id: t, line: feedStateOf(t).hardCap, source: feedStateOf(t).hardCapSource }));

const roomTeams = () => TEAM_IDS.filter((t) => feedStateOf(t).roomTeam).sort(byNickname);

// The real ledger is dual-source, so one exception can appear twice under two
// spellings ("Lu Dort" / "Luguentz Dort"). Same team, amount, and expiry is
// the same exception; keep the shortest label.
const liveTpes = () => {
  const seen = new Map<string, TpeSlot>();
  for (const s of Object.values(tpeLedger([])).flat()) {
    const k = `${s.team}|${s.amount}|${s.expires}`;
    const prev = seen.get(k);
    if (!prev || s.label.length < prev.label.length) seen.set(k, s);
  }
  return [...seen.values()].sort((a, b) => b.amount - a.amount);
};

const prettyDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

const tierRows = (ts: TeamLine[]) =>
  ts.map((t) => ({ label: t.name, value: `${fmtM(t.apron)} · ${TIER_LABEL[t.tier]}` }));

const APRON_BASIS =
  "Apron salary is measured the way the CBA builds it — signed salary plus unlikely bonuses and minimum add-backs — on signed contracts only. Unrenounced cap holds don't move a team up a tier here, so a team holding a free agent's rights can sit one tier lower than reporting that counts the hold. The /accuracy page lists the live cases.";

/* --------------------------------- posts --------------------------------- */

const PUBLISHED = "2026-10-20";

function salaryCapPost(): BlogPost {
  return {
    slug: "nba-salary-cap-2026-27",
    title: `The ${YEAR} NBA salary cap, tax, and aprons: every number that matters`,
    metaTitle: `NBA Salary Cap ${YEAR}: ${fmtM(C.salaryCap)} Cap, Tax Line, Aprons & MLEs`,
    metaDescription: `The ${YEAR} NBA salary cap is ${fmtFull(C.salaryCap)}. The luxury tax line, first and second aprons, mid-level exceptions, max salaries, and minimums — all the official figures in one place.`,
    dek: "The cap, tax line, both aprons, every exception, the max tiers, and the minimum scale, from the official cap memo.",
    answer: `The NBA salary cap for ${YEAR} is ${fmtFull(C.salaryCap)}. The luxury tax line is ${fmtFull(C.luxuryTaxLine)}, the first apron is ${fmtFull(C.firstApron)}, and the second apron is ${fmtFull(C.secondApron)}. The non-taxpayer mid-level exception is ${fmtFull(C.nonTaxpayerMLE)}, and a first-year max contract runs from ${fmtFull(C.maxSalary["0-6"])} to ${fmtFull(C.maxSalary["10+"])} depending on years of service.`,
    published: PUBLISHED,
    updated: PUBLISHED,
    sections: [
      {
        heading: "The four lines",
        body: [
          "Every team-building question in the apron era starts with where a team sits against these four numbers. Under the cap, a team can sign free agents into room. Over it, a team works with exceptions and matched trades. Past the tax line it pays the luxury tax. Past each apron, specific tools switch off.",
        ],
        rows: [
          { label: "Minimum team salary (90% of cap)", value: fmtFull(C.minTeamSalary) },
          { label: "Salary cap", value: fmtFull(C.salaryCap) },
          { label: "Luxury tax line", value: fmtFull(C.luxuryTaxLine) },
          { label: "First apron", value: fmtFull(C.firstApron) },
          { label: "Second apron", value: fmtFull(C.secondApron) },
        ],
      },
      {
        heading: "The exceptions",
        body: [
          "Exceptions are how an over-the-cap team adds salary without cap room. Which one a team can use depends on its apron position, and using some of them hard-caps the team for the rest of the season.",
        ],
        rows: [
          { label: "Non-taxpayer mid-level (hard-caps at the first apron)", value: fmtFull(C.nonTaxpayerMLE) },
          { label: "Taxpayer mid-level (hard-caps at the second apron)", value: fmtFull(C.taxpayerMLE) },
          { label: "Room mid-level (cap-room teams)", value: fmtFull(C.roomMLE) },
          { label: "Bi-annual exception (hard-caps at the first apron)", value: fmtFull(C.biAnnualException) },
        ],
      },
      {
        heading: "Max contracts",
        body: [
          "A max contract is a percentage of the cap set by the player's years of service. These are first-year figures; a contract can rise from there.",
        ],
        rows: [
          { label: "0–6 years of service (25%)", value: fmtFull(C.maxSalary["0-6"]) },
          { label: "7–9 years of service (30%)", value: fmtFull(C.maxSalary["7-9"]) },
          { label: "10+ years of service (35%)", value: fmtFull(C.maxSalary["10+"]) },
        ],
      },
      {
        heading: "Trade matching numbers",
        body: [
          `Teams below the aprons can take back more salary than they send. The middle band of the expanded formula is indexed to the cap: it's ${fmtFull(C.tradeMatch.escalatedFlatAddOn)} for ${YEAR}. The $250,000 allowance is not indexed. Teams at or above either apron match dollar for dollar.`,
        ],
        rows: [
          { label: "Expanded matching add-on (indexed)", value: fmtFull(C.tradeMatch.escalatedFlatAddOn) },
          { label: "Flat allowance", value: fmtFull(C.tradeMatch.addOn) },
          { label: "Estimated average player salary", value: fmtFull(C.estimatedAverageSalary) },
        ],
      },
      {
        heading: "The minimum scale",
        rows: minimumScale(),
      },
    ],
    faq: [
      {
        q: `What is the NBA salary cap for ${YEAR}?`,
        a: `${fmtFull(C.salaryCap)}, set at the start of the league year on June 30, 2026.`,
      },
      {
        q: `How much is the NBA luxury tax line for ${YEAR}?`,
        a: `${fmtFull(C.luxuryTaxLine)}. The first apron sits at ${fmtFull(C.firstApron)} and the second apron at ${fmtFull(C.secondApron)}.`,
      },
      {
        q: `What is the max contract in the NBA for ${YEAR}?`,
        a: `A first-year max is 25% of the cap (${fmtFull(C.maxSalary["0-6"])}) for players with 0–6 years of service, 30% (${fmtFull(C.maxSalary["7-9"])}) for 7–9 years, and 35% (${fmtFull(C.maxSalary["10+"])}) for 10 or more.`,
      },
      {
        q: `How much is the mid-level exception for ${YEAR}?`,
        a: `The non-taxpayer MLE is ${fmtFull(C.nonTaxpayerMLE)}, the taxpayer MLE is ${fmtFull(C.taxpayerMLE)}, and the room MLE is ${fmtFull(C.roomMLE)}.`,
      },
    ],
    related: [
      { href: "/terms/first-apron", label: "First apron" },
      { href: "/terms/second-apron", label: "Second apron" },
      { href: "/terms/mid-level-exception", label: "Mid-level exception" },
      { href: "/terms/minimum-contract", label: "Minimum contract" },
      { href: "/league", label: "League cap board" },
      { href: "/blog/nba-salary-cap-2027-28-projection", label: "2027-28 projection" },
    ],
  };
}

/** Next season's lines, from the league's own projection of the cap. The aprons
 * are ours: the agreement moves them by the same fraction as the cap. */
function nextSeasonPost(): BlogPost {
  const P = CAP_PROJECTION;
  const at = (line: number, cap: number = P.salaryCap) => scaledToCap(line, C.salaryCap, cap);
  const first = at(C.firstApron);
  const second = at(C.secondApron);
  const growth = ((P.salaryCap / C.salaryCap - 1) * 100).toFixed(1);
  const cap = `$${P.salaryCap / 1e6} million`;
  const reported = prettyDate(P.reported);
  return {
    slug: "nba-salary-cap-2027-28-projection",
    title: `The ${P.leagueYear} NBA salary cap and aprons: what is projected`,
    metaTitle: `NBA ${P.leagueYear} Salary Cap Projection: First & Second Apron`,
    metaDescription: `The NBA projects a ${cap} salary cap for ${P.leagueYear}. That puts the first apron at about ${fmtM(first)} and the second apron at about ${fmtM(second)}. How it is worked out.`,
    dek: `The league's ${cap} projection, and where it puts the tax line, both aprons and the max contracts.`,
    answer: `The NBA has told teams to expect a ${cap} salary cap and a $${P.luxuryTaxLine / 1e6} million luxury tax line in ${P.leagueYear}. At that cap the first apron would be about ${fmtM(first)} and the second apron about ${fmtM(second)}. The apron figures are estimates from the agreement's formula. The real numbers are set at the end of June 2027.`,
    published: "2026-12-16",
    updated: "2026-12-16",
    sections: [
      {
        heading: `${P.leagueYear} projected lines`,
        body: [`The cap and tax line are the league's projection, reported by Fred Katz of The Athletic on ${reported}. The aprons are worked out from that cap.`],
        rows: [
          { label: "Salary cap (league projection)", value: cap },
          { label: "Luxury tax line (league projection)", value: `$${P.luxuryTaxLine / 1e6} million` },
          { label: "First apron (estimate)", value: fmtM(first) },
          { label: "Second apron (estimate)", value: fmtM(second) },
        ],
      },
      {
        heading: `How that compares with ${YEAR}`,
        body: [`A ${cap} cap is ${growth}% above this season's ${fmtFull(C.salaryCap)}, so each apron rises by ${growth}% too.`],
        rows: [
          { label: "Salary cap", value: `${fmtM(C.salaryCap)} to ${fmtM(P.salaryCap)}` },
          { label: "First apron", value: `${fmtM(C.firstApron)} to ${fmtM(first)}` },
          { label: "Second apron", value: `${fmtM(C.secondApron)} to ${fmtM(second)}` },
        ],
      },
      {
        heading: "How the aprons are set",
        body: [
          "The agreement fixes each apron's 2023-24 level and multiplies it by how much the cap has grown since (Art. VII §2(a)(4)(iii)). So the aprons move by the same percentage as the cap, and a cap projection is enough to place them.",
          `Each $1 million on the cap moves the first apron by about $${(C.firstApron / C.salaryCap).toFixed(2)} million and the second by about $${(C.secondApron / C.salaryCap).toFixed(2)} million.`,
          `The league's figures are rounded, so treat these as good to within about a million dollars. The tax line is 121.5% of the cap (§2(a)(4)(ii)), which is ${fmtM(P.salaryCap * 1.215)} at exactly ${cap}, a little above the $${P.luxuryTaxLine / 1e6} million the league gave.`,
        ],
      },
      {
        heading: `Max contracts at a ${cap} cap`,
        body: ["A max contract starts at 25%, 30% or 35% of the cap, by years of service."],
        rows: [
          { label: "0–6 years of service (25%)", value: fmtM(P.salaryCap * 0.25) },
          { label: "7–9 years of service (30%)", value: fmtM(P.salaryCap * 0.3) },
          { label: "10+ years of service (35%)", value: fmtM(P.salaryCap * 0.35) },
        ],
      },
      {
        heading: "What has changed",
        body: [
          `On June 30, 2026 the league projected a $${P.previous.salaryCap / 1e6} million cap and a $${P.previous.secondApron / 1e6} million second apron for ${P.leagueYear}. It raised the cap by $${(P.salaryCap - P.previous.salaryCap) / 1e6} million on ${reported}.`,
        ],
      },
    ],
    faq: [
      {
        q: `What is the second apron projected to be in ${P.leagueYear}?`,
        a: `About ${fmtM(second)}, up from ${fmtM(C.secondApron)} in ${YEAR}. That is an estimate from the league's ${cap} cap projection.`,
      },
      {
        q: `What is the first apron projected to be in ${P.leagueYear}?`,
        a: `About ${fmtM(first)}, up from ${fmtM(C.firstApron)} in ${YEAR}.`,
      },
      {
        q: `When is the ${P.leagueYear} salary cap announced?`,
        a: `At the end of June 2027, just before the new league year begins. Until then every ${P.leagueYear} figure is a projection.`,
      },
    ],
    related: [
      { href: "/blog/nba-salary-cap-2026-27", label: `${YEAR} cap and aprons` },
      { href: "/blog/nba-teams-over-the-apron-2026-27", label: "Teams over the aprons now" },
      { href: "/terms/second-apron", label: "Second apron" },
      { href: "/terms/first-apron", label: "First apron" },
    ],
  };
}

function apronTeamsPost(): BlogPost {
  const second = inTier("second_apron");
  const first = inTier("first_apron");
  const tax = inTier("taxpayer");
  const lines = teamLines();
  return {
    slug: "nba-teams-over-the-apron-2026-27",
    title: `Which NBA teams are over the first and second apron in ${YEAR}?`,
    metaTitle: `NBA Teams Over the First & Second Apron (${YEAR}) — All 30 Payrolls`,
    metaDescription: `Every NBA team's ${YEAR} apron salary, ranked: which teams are over the second apron (${fmtM(C.secondApron)}), the first apron (${fmtM(C.firstApron)}), and the tax line. Updated with current rosters.`,
    dek: "All 30 payrolls against the tax line and both aprons, from current signed contracts.",
    answer: `As of ${prettyDate(DATA_AS_OF)}, ${second.length ? `${second.length} team${second.length === 1 ? " is" : "s are"}` : "no team is"} over the ${YEAR} second apron of ${fmtM(C.secondApron)}${second.length ? ` (${nicknames(second)})` : ""}, and ${first.length}${second.length ? " more" : ""} ${first.length === 1 ? "is" : "are"} over the first apron of ${fmtM(C.firstApron)}${first.length ? ` (${nicknames(first)})` : ""}. Another ${tax.length} ${tax.length === 1 ? "sits" : "sit"} above the luxury tax line but below the aprons.`,
    published: PUBLISHED,
    updated: DATA_AS_OF,
    sections: [
      {
        heading: "Over the second apron",
        body: second.length
          ? [
              `These teams can't combine salaries in a trade, can't send cash, can't use any mid-level exception, and must match incoming salary dollar for dollar. Their first-round pick seven drafts out is frozen while they stay there.`,
            ]
          : ["No team is over the second apron on signed salary right now."],
        rows: tierRows(second),
      },
      {
        heading: "Over the first apron",
        body: first.length
          ? [
              "These teams lose expanded trade matching, can't acquire a player by sign-and-trade, and can't use a traded-player exception created before this offseason. They can still aggregate salaries, but doing so hard-caps them at the second apron.",
            ]
          : ["No team sits between the two aprons right now."],
        rows: tierRows(first),
      },
      {
        heading: "Every team, ranked by apron salary",
        body: [APRON_BASIS],
        rows: tierRows(lines),
      },
    ],
    faq: [
      {
        q: `Which NBA teams are over the second apron in ${YEAR}?`,
        a: second.length
          ? `On signed salary as of ${prettyDate(DATA_AS_OF)}: ${nicknames(second)}.`
          : `None on signed salary as of ${prettyDate(DATA_AS_OF)}.`,
      },
      {
        q: `Which NBA teams are over the first apron in ${YEAR}?`,
        a: `Between the aprons as of ${prettyDate(DATA_AS_OF)}: ${nicknames(first)}. Teams over the second apron are over the first too.`,
      },
      {
        q: "Can a team get back under the apron during the season?",
        a: "Yes. Apron status is measured whenever a move is made, so a team can trade or waive its way below a line, and the restrictions lift for later moves. A hard cap is different: once a move triggers one, the team can't go above that line at any point that season.",
      },
    ],
    related: [
      { href: "/terms/second-apron", label: "Second apron" },
      { href: "/terms/first-apron", label: "First apron" },
      { href: "/blog/nba-teams-hard-capped-2026-27", label: "Hard-capped teams" },
      { href: "/league", label: "League cap board" },
    ],
  };
}

function hardCapPost(): BlogPost {
  const capped = cappedTeams();
  const atFirst = capped.filter((t) => hardCapLevelOf(t.line) === "first_apron");
  const atSecond = capped.filter((t) => hardCapLevelOf(t.line) === "second_apron");
  const room = roomTeams();
  return {
    slug: "nba-teams-hard-capped-2026-27",
    title: `Which NBA teams are hard-capped in ${YEAR}, and what triggered it`,
    metaTitle: `Hard-Capped NBA Teams ${YEAR} — Every Team and the Move That Did It`,
    metaDescription: `${capped.length} NBA teams are hard-capped for ${YEAR}. The full list, the move that triggered each hard cap, and what it means for trades and signings the rest of the season.`,
    dek: "The full list, the move that triggered each one, and why it matters at the trade deadline.",
    answer: `As of ${prettyDate(DATA_AS_OF)}, ${capped.length} NBA teams are hard-capped for ${YEAR}: ${atFirst.length} at the first apron (${fmtM(C.firstApron)}) and ${atSecond.length} at the second apron (${fmtM(C.secondApron)}). A hard cap can't be crossed for any reason for the rest of the season, so every later trade and signing those teams make has to fit under it.`,
    published: PUBLISHED,
    updated: DATA_AS_OF,
    sections: [
      {
        heading: "What triggers a hard cap",
        body: [
          "A hard cap isn't a penalty. It's the price of a tool. Use the non-taxpayer mid-level or the bi-annual exception, acquire a player by sign-and-trade, take back extra salary through expanded matching, or sign a waived player whose old contract topped the mid-level, and the first apron becomes a wall for the rest of the season.",
          "Using the taxpayer mid-level, combining salaries in a trade, or sending cash in a trade hard-caps a team at the second apron instead.",
        ],
      },
      {
        heading: "Hard-capped at the first apron",
        rows: atFirst.map((t) => ({ label: teamMeta(t.id).name, value: t.source ?? "July moves" })),
      },
      ...(atSecond.length
        ? [
            {
              heading: "Hard-capped at the second apron",
              rows: atSecond.map((t) => ({ label: teamMeta(t.id).name, value: t.source ?? "July moves" })),
            },
          ]
        : []),
      {
        heading: "Cap-room teams",
        body: [
          room.length
            ? `${room.length} teams operated under the cap this July: ${room.map(teamNickname).join(", ")}. Using cap room isn't a hard cap, but it costs the team its non-taxpayer mid-level and bi-annual for the season (it keeps the smaller room mid-level) and renounces any traded-player exceptions it was carrying.`
            : "No team operated as a cap-room team this July.",
        ],
      },
      {
        heading: "Why it matters at the deadline",
        body: [
          "A hard-capped team near its line can't take on salary in a trade even when the matching math works. A deal that's legal for a team with the same payroll and no hard cap is illegal for one that used the full mid-level in July. The trade machine checks each team's actual line, not just its current tier.",
        ],
      },
    ],
    faq: [
      {
        q: "What does it mean for an NBA team to be hard-capped?",
        a: "The team's total salary can't exceed a fixed line, the first or second apron, at any point for the rest of the season, for any reason. Normally a team can go over the cap and the aprons. A hard cap removes that.",
      },
      {
        q: `Which NBA teams are hard-capped in ${YEAR}?`,
        a: capped.length
          ? `As of ${prettyDate(DATA_AS_OF)}: ${capped.map((t) => `${teamNickname(t.id)} (${t.source ?? "July moves"})`).join("; ")}.`
          : "None so far.",
      },
      {
        q: "Does a hard cap last more than one season?",
        a: "It lasts for the salary cap year in which it was triggered, through June 30. A team that trades after the regular season ends can carry certain restrictions into the next season too.",
      },
    ],
    related: [
      { href: "/terms/hard-cap", label: "Hard cap" },
      { href: "/terms/mid-level-exception", label: "Mid-level exception" },
      { href: "/terms/bi-annual-exception", label: "Bi-annual exception" },
      { href: "/blog/nba-teams-over-the-apron-2026-27", label: "Teams over the apron" },
    ],
  };
}

function tpePost(): BlogPost {
  const tpes = liveTpes();
  const top = tpes.slice(0, 15);
  return {
    slug: "biggest-nba-trade-exceptions",
    title: "The biggest traded-player exceptions in the NBA right now",
    metaTitle: `Biggest NBA Trade Exceptions (TPEs) ${YEAR} — Amounts & Expirations`,
    metaDescription: `Every usable NBA traded-player exception, largest first: the team, the player it came from, the amount, and when it expires. ${tpes.length} live TPEs as of ${prettyDate(DATA_AS_OF)}.`,
    dek: "Who has one, how big it is, when it expires, and what it can absorb.",
    answer: tpes.length
      ? `As of ${prettyDate(DATA_AS_OF)}, there are ${tpes.length} usable traded-player exceptions in the league. The largest is the ${teamNickname(tpes[0]!.team)}' ${fmtM(tpes[0]!.amount)} ${tpes[0]!.label}, which expires ${prettyDate(tpes[0]!.expires)}. A TPE lets an over-the-cap team take in a player's salary without sending matching salary back, up to the exception's amount.`
      : `There are no usable traded-player exceptions in the league as of ${prettyDate(DATA_AS_OF)}.`,
    published: PUBLISHED,
    updated: DATA_AS_OF,
    sections: [
      {
        heading: "The largest live TPEs",
        body: [
          "Exceptions held by teams that used cap room this summer are left out. Using room renounces a team's standing exceptions.",
        ],
        rows: top.map((s) => ({
          label: `${teamMeta(s.team).name} — ${s.label.replace(/ TPE$/, "")}`,
          value: `${fmtM(s.amount)} · exp. ${s.expires}`,
        })),
      },
      {
        heading: "How a TPE works",
        body: [
          "When a team sends out more salary than it takes back, it can keep the difference as an exception for one year. Later, it can absorb a player into that exception with nothing going back, which is why TPEs show up in salary dumps and deadline deals.",
          "A TPE can't be combined with another player's salary to match a bigger contract, and it can't be used to sign a free agent. A TPE created before this offseason can't be used if it would leave the team over the first apron, and using one hard-caps the team there for the season.",
        ],
      },
    ],
    faq: [
      {
        q: "Which NBA team has the biggest trade exception?",
        a: tpes.length
          ? `The ${teamMeta(tpes[0]!.team).name}, with a ${fmtM(tpes[0]!.amount)} exception from ${tpes[0]!.label.replace(/ TPE$/, "")}, expiring ${prettyDate(tpes[0]!.expires)}.`
          : "No team holds a usable TPE right now.",
      },
      {
        q: "Can a traded-player exception be used to sign a free agent?",
        a: "No. A TPE only absorbs a player acquired by trade (or claimed off waivers). Free agents need cap room, a mid-level or bi-annual exception, Bird rights, or the minimum.",
      },
    ],
    related: [
      { href: "/terms/traded-player-exception", label: "Traded-player exception" },
      { href: "/terms/salary-matching", label: "Salary matching" },
      { href: "/terms/hard-cap", label: "Hard cap" },
    ],
  };
}

function tradeChecklistPost(): BlogPost {
  return {
    slug: "how-to-tell-if-an-nba-trade-works",
    title: "How to tell if an NBA trade actually works under the 2023 CBA",
    metaTitle: "Does This NBA Trade Work? A 7-Step CBA Checklist for the Apron Era",
    metaDescription:
      "Salary matching is only the first check. The seven rules that decide whether an NBA trade is legal in the apron era — aggregation, hard caps, sign-and-trades, the Stepien rule, and trade freezes.",
    dek: "Salaries matching is step one of seven. Here are the other six.",
    answer: `An NBA trade is legal only if it clears seven checks for every team involved: salary matching for that team's apron tier, the second-apron ban on combining salaries and sending cash, any hard cap the team triggered earlier in the season, sign-and-trade rules, the Stepien rule on future first-round picks, trade-eligibility dates for recently signed players, and roster limits. A salary check alone covers only the first.`,
    published: PUBLISHED,
    updated: PUBLISHED,
    sections: [
      {
        heading: "1. Salary matching, by tier",
        body: [
          `A team under the cap can absorb salary into its room. A team over the cap but below the first apron can take back more than it sends: the greater of 125% of outgoing salary plus $250,000, or the lesser of 200% plus $250,000 and outgoing plus ${fmtFull(C.tradeMatch.escalatedFlatAddOn)}. A team at or above either apron after the trade matches dollar for dollar.`,
        ],
      },
      {
        heading: "2. Aggregation and cash",
        body: [
          `A team over the second apron (${fmtM(C.secondApron)}) can't combine two or more contracts to match one bigger salary, and can't send cash. Any team that aggregates or sends cash is hard-capped at the second apron for the rest of the season, so the deal also has to leave it below that line.`,
        ],
      },
      {
        heading: "3. Hard caps from earlier moves",
        body: [
          "This is the one trade calculators miss most. A team that used the non-taxpayer mid-level in July is hard-capped at the first apron all season. A January trade that would push it one dollar over is illegal, even when the salaries match.",
        ],
      },
      {
        heading: "4. Sign-and-trades",
        body: [
          "The acquiring team is hard-capped at the first apron and can't already be over it. The contract has to run three to four seasons, can't be signed with the mid-level, and has to happen before the regular season starts. The team sending the player still has to match the return on its own side.",
        ],
      },
      {
        heading: "5. The Stepien rule",
        body: [
          "A team can't leave itself without a first-round pick in two consecutive future drafts. That counts picks dealt in earlier trades, not just the ones in this deal. Picks can only be traded up to seven drafts out.",
        ],
      },
      {
        heading: "6. Trade-eligibility dates",
        body: [
          "A player signed as a free agent this offseason generally can't be traded until December 15, or three months after signing if that's later. Re-signed players with large raises, recent draft picks, and newly acquired players each have their own windows.",
        ],
      },
      {
        heading: "7. Roster limits",
        body: [
          "Each team has to stay within the roster maximum after the deal. A three-for-one sends two extra players somewhere, and the receiving team may have to waive someone.",
        ],
      },
      {
        heading: "Checking all seven at once",
        body: [
          "The Over the Apron trade machine runs every one of these checks on every team in the deal, using current contracts and each team's real July moves, and names the rule (with the CBA article when one applies) when a deal fails. A move that trips a hard cap carries forward into every move you make after it.",
        ],
      },
    ],
    faq: [
      {
        q: "Why does a trade machine say a deal works when the league wouldn't allow it?",
        a: "Many trade machines only test salary matching. Under the 2023 CBA, deals also fail on aggregation bans, hard caps triggered by earlier moves, sign-and-trade rules, the Stepien rule, and trade-eligibility dates, none of which show up in a salary check.",
      },
      {
        q: "Can a second-apron team make a trade?",
        a: "Yes, as long as it takes back no more salary than it sends, doesn't combine outgoing salaries to match a bigger contract, and sends no cash.",
      },
      {
        q: "When can players signed in free agency be traded?",
        a: "Generally on December 15, or three months after the signing if that comes later.",
      },
    ],
    related: [
      { href: "/terms/salary-matching", label: "Salary matching" },
      { href: "/terms/second-apron", label: "Second apron" },
      { href: "/terms/stepien-rule", label: "Stepien rule" },
      { href: "/deadlines", label: "Deadlines" },
      { href: "/", label: "Open the trade machine" },
    ],
  };
}

function aboutTheMachinePost(): BlogPost {
  return {
    slug: "nba-trade-machine-that-checks-the-apron",
    title: "An NBA trade machine that checks the apron rules, not just the salaries",
    metaTitle: "NBA Trade Machine With Apron Rules, Hard Caps & CBA Citations",
    metaDescription:
      "Over the Apron is a free NBA trade machine and offseason simulator built on the 2023 CBA. It checks apron restrictions, hard caps, sign-and-trades, and the Stepien rule, and cites the rule when a move is blocked.",
    dek: "What Over the Apron checks, how it's tested against real moves, and where it's still approximate.",
    answer:
      "Over the Apron (overtheapron.com) is a free NBA trade machine and offseason simulator built around the 2023 collective bargaining agreement. Beyond salary matching, it checks first- and second-apron restrictions, hard caps triggered by earlier moves, sign-and-trade rules, Bird rights, trade-eligibility dates, and the Stepien rule, and when a move is blocked it names the rule and cites the CBA provision.",
    published: PUBLISHED,
    updated: "2026-12-26",
    sections: [
      {
        heading: "Why another trade machine",
        body: [
          "Since 2023, salary matching is the easy part of an NBA trade. Deals now live or die on the apron system: a team that used the mid-level in July is hard-capped all season, a second-apron team can't combine two contracts to match one, and a sign-and-trade hard-caps whoever receives the player. A tool that only adds up salaries will say yes to deals the league would reject.",
        ],
      },
      {
        heading: "What it does",
        body: [
          "Trades: build a deal between any teams and get a verdict for each side, with the rule and citation when it fails. A trade finder searches for packages that clear the rules for a player you name.",
          "Free agency: sign players with cap room, the mid-level, the bi-annual, the minimum, or Bird, Early-Bird, and Non-Bird rights at each player's real ceiling. Renounce cap holds, match offer sheets, run extensions, waive and stretch.",
          "A whole offseason: moves stack. A hard cap triggered by your first signing applies to your fifth trade. Draft picks you deal stay dealt, and the Stepien rule counts them. Share a link and anyone can pick up the offseason where you left it.",
          "Current data: rosters, contracts, traded-player exceptions, and each team's real July moves, refreshed through the season.",
        ],
      },
      {
        heading: "How it's tested",
        body: [
          "Real NBA moves are legal by definition, so the engine is tested against them. The real trades, sign-and-trades, and veteran signings from the July 1, 2026 free-agency opening are replayed against the state each team was in when it made the move, and every one of them passes.",
          "Reported contracts are also back-solved to the cap math. Trae Young's four years and $212.8 million, for example, come to a first season of $49,488,300, the 30% maximum to the dollar.",
        ],
      },
      {
        heading: "Where it's approximate",
        body: [
          "The /accuracy page lists every number that's estimated and the few moves made outside the board, such as renegotiations and two-way contracts. If you find a rule it gets wrong, the About page has an email address.",
        ],
      },
      {
        heading: "Who built it",
        body: [
          "Over the Apron is an independent project by Ben Bartlett, built during the 2026 offseason. It isn't affiliated with or endorsed by the NBA or the NBPA.",
        ],
      },
    ],
    faq: [
      {
        q: "Is there an NBA trade machine that checks the second apron?",
        a: "Yes. Over the Apron (overtheapron.com) checks second-apron aggregation and cash bans, first-apron restrictions, and hard caps from earlier moves, and cites the CBA provision when a trade is blocked.",
      },
      {
        q: "Is Over the Apron free?",
        a: "Yes. It runs in the browser with no account.",
      },
      {
        q: "Can I simulate a whole NBA offseason?",
        a: "Yes. Trades, signings, extensions, renouncements, and waivers stack in sequence, and each move is checked against the state the earlier ones left behind.",
      },
    ],
    related: [
      { href: "/", label: "Open the trade machine" },
      { href: "/guide", label: "How to play" },
      { href: "/accuracy", label: "What the board enforces and estimates" },
      { href: "/blog/how-to-tell-if-an-nba-trade-works", label: "The 7-step trade checklist" },
    ],
  };
}

function buyoutPost(): BlogPost {
  const m = buyoutMarket();
  const green = greenCase();
  const mle = fmtM(C.nonTaxpayerMLE);
  const line = fmtM(C.firstApron);
  const names = (ts: { team: string }[]) => ts.map((t) => teamNickname(t.team)).join(", ");
  const used = m.usedTaxpayer.map((t) => `${teamNickname(t.team)} (${t.player})`).join(", ");
  // Under the line and still barred: the teams the payroll test would pass.
  const caught = m.usedTaxpayer.filter((t) => t.room >= m.minimumCharge);
  // The teams Shams Charania named on ESPN's "Get Up", Dec 30, 2026, as
  // "among the leaders to potentially sign Draymond Green" (NBC Sports Bay Area).
  const suitors = ["HOU", "BOS", "SAS", "PHI", "LAL"].map((t) => m.can.find((x) => x.team === t)).filter((t) => t !== undefined).sort((a, b) => b.offer - a.offer);
  const rockets = m.can.find((t) => t.team === "HOU");
  // Before any credit for a suspension, which comes off the tax and not the
  // payroll: Houston has one of $62,731. So nothing here is to the dollar.
  const taxRoom = (team: string) => C.luxuryTaxLine - teamSalary(leagueData(BASE_CONTRACTS), team, YEAR);
  const underTax = suitors.filter((t) => taxRoom(t.team) > 0);
  const nearTax = (n: number) => (n < 100_000 ? "less than $100,000" : `about ${fmtM(n)}`);
  const minimumFits = underTax.filter((t) => taxRoom(t.team) >= m.minimumCharge);
  const minimumCrosses = underTax.filter((t) => taxRoom(t.team) < m.minimumCharge);
  const derozan = freeAgentsOf(BASE_CONTRACTS).find((f) => f.playerName === "DeMar DeRozan" && f.terminated);
  const derozanBars = derozan ? TEAM_IDS.flatMap((t) => signingBars(derozan, t, 0)) : [];
  return {
    slug: "nba-buyout-rules-who-can-sign",
    title: "Which teams can sign a player bought out of a big contract?",
    metaTitle: `NBA Buyout Rules ${YEAR}: Which Teams Can Sign Whom`,
    metaDescription: `A player released in season from a contract above ${mle} can't sign with a team over the first apron, or one that used its taxpayer mid-level. All 30 teams today, and Draymond Green's case.`,
    dek: "The mid-level line, the first apron, and which of Draymond Green's suitors could pay him more than the minimum.",
    answer: `A player released during the season from a contract paying more than the ${mle} mid-level can sign only with a team that stays under the first apron, ${line}, and hasn't used its taxpayer mid-level this season. As of ${prettyDate(DATA_AS_OF)} that is ${m.can.length} of the 30 teams. Of the rest, ${m.over.length} are over the apron (${names(m.over)})${m.tight.length ? `, ${m.tight.length} are under it by less than a minimum contract (${names(m.tight)})` : ""}, and ${m.usedTaxpayer.length} used the taxpayer mid-level: ${used}.`,
    published: "2026-12-30",
    updated: DATA_AS_OF,
    sections: [
      {
        heading: "The rule",
        body: [
          `The agreement lists the moves only a team under an apron can make (Art. VII §2(e)(4)). Row D is signing, during the regular season, a player whose contract "was terminated during such Regular Season" and "prior to such termination, provided for a Salary" above the non-taxpayer mid-level, ${fmtFull(C.nonTaxpayerMLE)} this season.`,
          `The team has to be under the first apron with him on its books, and it is capped there for the rest of the season. What the new team pays him doesn't matter. A minimum contract counts the same as any other, and in late December a veteran's adds ${fmtM(m.minimumCharge)} to the payroll.`,
          "The words \"prior to such termination\" settle one question about buyouts. The contract is measured as it stood before he was let go, so giving money back to get out of it doesn't bring him under the line.",
        ],
      },
      {
        heading: "The taxpayer mid-level closes the door",
        body: [
          'Being under the apron isn\'t enough. "A Team may not engage in any transaction set forth in rows A through F of the Transaction Restrictions Table if it has previously signed a Player Contract pursuant to the Taxpayer Mid-Level Salary Exception during such Salary Cap Year" (Art. VII §2(e)(2)(iii)(B)). Signing a released player is row D.',
          ...caught.map(
            (t) =>
              `That is what stops the ${teamNickname(t.team)}. Their payroll is ${fmtM(t.apron)} against the aprons, ${fmtM(t.room)} under the line. They signed ${t.player} with the taxpayer mid-level, so no player released from a contract above ${mle} can join them this season.`,
          ),
          ...(caught.length ? [] : [`The ${m.usedTaxpayer.length} teams that have used it this season are over the first apron too. Getting under it wouldn't open this to them.`]),
          "The same sentence takes away the full mid-level, the bi-annual exception, a sign-and-trade for another team's free agent, and taking back more than 100% of outgoing salary plus $250,000 in a trade.",
        ],
        rows: m.usedTaxpayer.map((t) => ({ label: teamMeta(t.team).name, value: `${t.player} · ${fmtM(t.apron)}` })),
      },
      ...(rockets
        ? [
            {
              heading: "A small mid-level contract isn't always the taxpayer one",
              body: [
                "Houston signed Marcus Smart in July for two years at $6,064,000, the taxpayer amount to the dollar, and the deal was reported on July 1 as the taxpayer mid-level. But a team can use that exception only if it finishes over the first apron (Art. VII §6(f)(1)). When the contract was filed on July 10 the Rockets had already traded Dorian Finney-Smith and were under it. They used part of the full mid-level.",
                'The agreement has a rule for that. If such a team later goes over the first apron, it "will be deemed to have used the Taxpayer Mid-Level Salary Exception instead" and loses the rest of the full one (Art. VII §6(f)(5)). Houston hasn\'t gone over, so it can still sign a player released from a big contract.',
                "Correction: for part of December 30 this post, and the board, said the Rockets couldn't. That read Smart's contract as the taxpayer mid-level, and it was wrong.",
              ],
            },
          ]
        : []),
      ...(green && suitors.length
        ? [
            {
              heading: "What Green's suitors could pay him",
              body: [
                `ESPN's Shams Charania said on December 30 that five teams are among the leaders to sign him if he is bought out. ${suitors.length === 5 ? "All five can" : `${suitors.length} of them can`}, and they can't all pay the same.`,
                ...(underTax.length
                  ? [
                      `The luxury tax is a separate line, ${fmtM(C.luxuryTaxLine)}. It is a cost and not a bar. A minimum contract for him would add ${fmtM(m.minimumCharge)} to a payroll.${minimumFits.length ? ` ${minimumFits.map((t) => `the ${teamNickname(t.team)} would have ${nearTax(taxRoom(t.team) - m.minimumCharge)} left under it`).join(" and ").replace(/^t/, "T")}${minimumFits.some((t) => t.offer) ? ". Using the full bi-annual would put either one over" : ""}.` : ""}${minimumCrosses.length ? ` ${minimumCrosses.map((t) => `The ${teamNickname(t.team)} are ${nearTax(taxRoom(t.team))} under it today, so any signing takes them over`).join(". ")}.` : ""}`,
                    ]
                  : []),
              ],
              rows: suitors.map((t) => ({
                label: teamMeta(t.team).name,
                value: `${t.offer ? `up to ${fmtM(t.offer)} · ${t.via}` : "Minimum contract"} · ${taxRoom(t.team) >= 0 && taxRoom(t.team) < 100_000 ? "less than $0.1M" : fmtM(Math.abs(taxRoom(t.team)))} ${taxRoom(t.team) >= 0 ? "under" : "over"} the tax${t.rosterFull ? " · roster full" : ""}`,
              })),
            },
          ]
        : []),
      ...(green
        ? [
            {
              heading: "Draymond Green's case",
              body: [
                `Golden State agreed on December 29 to trade Green, Kristaps Porzingis, Moses Moody and a first-round pick to Washington for Anthony Davis.${green.pending ? ` As of ${prettyDate(DATA_AS_OF)} the trade isn't official.` : ""} Green's contract pays ${fmtM(green.salary)} this season, so if the Wizards buy him out, the rule covers him.`,
                "He couldn't go back to the Warriors, for two separate reasons:",
                ...green.warriors,
                "The Wizards couldn't sign him again either. A team that buys a player out waits a year, or until the July 1 after his contract would have ended, whichever is later (Art. VII §7(d)(5)(ii)).",
              ],
            },
            {
              heading: "What if a third team lets him go?",
              body: [
                "One of the two reasons goes away. The no-return rule names the team that traded him to the team that waived him, and nobody further back. If Washington sent Green on and his next team let him go, the rule would stop the Wizards and not the Warriors.",
                "Minnesota got a player back that way last season. It traded Mike Conley to Chicago in February, Chicago sent him to Charlotte, Charlotte waived him, and the Timberwolves signed him two weeks after they traded him. The rule applied to the Bulls.",
                "It wouldn't be enough for Golden State this season. This one stays, whatever its payroll:",
                ...green.rerouted.warriors,
              ],
            },
          ]
        : []),
      {
        heading: "How much does a player give back?",
        body: [
          "Often what a minimum contract with his next team would pay him for the rest of the season, so signing one leaves him even. When Charlotte bought out Kyle Lowry in February 2024 he gave back $1,138,964 of a $29.7 million salary, which is the ten-year minimum for 62 of the season's 174 days. Philadelphia then paid him more than that, about $2.8 million. Kentavious Caldwell-Pope gave Memphis back $3,876,529 of $21.6 million in July 2026, and that is what Philadelphia then paid him.",
          "A player with a bigger contract waiting can give back more. Klay Thompson gave Dallas about $9.8 million of $17.5 million in August 2026 and signed for two years and $11.5 million in Miami.",
          `He can't give back what he has already been paid. The team keeps the rest on its books as dead money.`,
        ],
      },
      {
        heading: `Teams that can sign one (${m.can.length})`,
        body: [
          `Each figure is the most the team could pay this season and stay under the first apron. A team with fifteen players has to waive one first.`,
        ],
        rows: m.can.map((t) => ({
          label: teamMeta(t.team).name,
          value: `${t.offer ? `${fmtM(t.offer)} · ${t.via}` : "Minimum contract"}${t.rosterFull ? " · roster full" : ""}`,
        })),
      },
      {
        heading: "Over the first apron, or too close to it",
        rows: [...m.over, ...m.tight].map((t) => ({
          label: teamMeta(t.team).name,
          value: t.room < 0 ? `${fmtM(-t.room)} over` : `${fmtFull(t.room)} under`,
        })),
      },
    ],
    faq: [
      ...(green
        ? [
            { q: "Can Draymond Green go back to the Warriors after a buyout?", a: `No. ${green.warriors.join(" ")}` },
            ...(rockets
              ? [
                  {
                    q: "Can the Rockets sign Draymond Green?",
                    a: `Yes, if he is bought out${rockets.offer ? `, for up to ${fmtM(rockets.offer)} this season` : ", for a minimum contract"}. They are under the first apron and have part of the full mid-level left. Signing him would cap them at that apron, ${line}, for the rest of the season.`,
                  },
                ]
              : []),
          ]
        : []),
      {
        q: "How much money does a player give back in a buyout?",
        a: "Often about what a minimum contract with his next team would pay him for the rest of the season. Kyle Lowry gave back $1,138,964 of $29.7 million in February 2024, exactly the minimum for the 62 days left. The two sides can agree on any amount up to what he hasn't earned yet.",
      },
      {
        q: "Does giving money back in a buyout change which teams can sign him?",
        a: "No. The rule reads the contract as it stood before it was terminated.",
      },
      {
        q: "Does the rule cover a player waived before the season?",
        a: "No. Both the release and the new contract have to come during the regular season.",
      },
      {
        q: `What about a player who made less than ${mle}?`,
        a: `The first apron doesn't stop anyone from signing him.${derozan && derozanBars.length ? ` DeMar DeRozan, whom Denver waived on ${shortDate(derozan.terminated!.on)}, made less than that, so only his last two teams are out. ${derozanBars.map((b) => b.text).join(" ")}` : ""}`,
      },
    ],
    related: [
      { href: "/rules#taxpayer-mid-level-bar", label: "The rule in the agreement's words" },
      { href: "/terms/first-apron", label: "First apron" },
      { href: "/terms/mid-level-exception", label: "Mid-level exception" },
      { href: "/blog/nba-teams-over-the-apron-2026-27", label: "Teams over the apron" },
      { href: "/", label: "Try a signing on the board" },
    ],
  };
}

/* ------------------------------- the index ------------------------------- */

/** Newest data first; explainers after. Built once per server render. */
export function blogPosts(): BlogPost[] {
  return [
    buyoutPost(),
    apronTeamsPost(),
    hardCapPost(),
    tpePost(),
    salaryCapPost(),
    nextSeasonPost(),
    tradeChecklistPost(),
    aboutTheMachinePost(),
  ];
}

export const postBySlug = (slug: string) => blogPosts().find((p) => p.slug === slug);

export { prettyDate };
