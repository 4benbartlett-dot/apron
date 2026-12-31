/** Plain-English explainers for the CBA terms the UI surfaces. Opened from
 * clickable chips/badges via <Term>. Keep each body 2–3 sentences, concrete,
 * and cite the CBA article where it helps. */
export interface GlossaryEntry {
  title: string;
  body: string;
  cite?: string;
}

export const GLOSSARY = {
  // ---- cap-sheet tiers -----------------------------------------------------
  below_cap: {
    title: "Under the cap",
    body: "Team salary is below the salary cap, so the team has cap room: it can sign free agents or absorb traded salary directly into that space instead of matching salaries.",
    cite: "2023 CBA · Art. VII",
  },
  over_cap: {
    title: "Over the cap",
    body: "Above the cap but below the luxury-tax line. The team can't use cap room, so signings go through exceptions (MLE, Bird rights, minimums) and trades must satisfy salary matching.",
    cite: "2023 CBA · Art. VII",
  },
  taxpayer: {
    title: "Luxury tax",
    body: "Team salary is above the tax line, so the owner pays an escalating tax on the overage. Being a taxpayer also shrinks which exceptions are available (the full MLE gives way to the smaller Taxpayer MLE).",
    cite: "2023 CBA · Art. VII §2",
  },
  first_apron: {
    title: "First apron",
    body: "A hard line a few million above the tax. Teams over it lose tools: no sign-and-trade acquisitions, no expanded matching in trades (100% only), no regular-season waiver-market signings when the terminated contract was above the NT-MLE, and no pre-existing TPE use. Some moves (using the full MLE, acquiring via sign-and-trade, a qualifying waiver signing, or expanded matching) hard-cap a team AT this line for the whole season.",
    cite: "2023 CBA · Art. VII §2(e)",
  },
  second_apron: {
    title: "Second apron",
    body: "The most restrictive tier, above the first apron. Second-apron teams can't aggregate salaries in a trade (no combining two players to match one), can't send cash, can't use any MLE, and their own first-round pick seven drafts out is frozen; repeat second-apron seasons can drop it to the end of the first round. Designed to make super-team payrolls painful to operate.",
    cite: "2023 CBA · Art. VII §2(e), §2(f)",
  },
  cap: {
    title: "Salary cap",
    body: "The league-wide ceiling on team salary, set each July from projected basketball-related income. It's a soft cap: teams routinely exceed it using exceptions like Bird rights and the MLE — the real walls are the aprons above it.",
    cite: "2023 CBA · Art. VII §2",
  },
  tax: {
    title: "Luxury-tax line",
    body: "The threshold above the cap where the owner starts paying tax on overage, at rates that escalate with distance and with repeat-offender status. Many rules key off it: taxpayer exceptions, apron lines, and the mid-level's size.",
    cite: "2023 CBA · Art. VII §2",
  },

  // ---- signing mechanisms --------------------------------------------------
  bird: {
    title: "Bird rights",
    body: "An exception letting a team exceed the cap to re-sign its own free agent who's been on the roster ~3 seasons, up to his max. This is how expensive rosters keep their stars — and it's the one signing tool even second-apron teams keep. Renouncing a free agent forfeits it. (And yes — named after Larry.)",
    cite: "2023 CBA · Art. VII §6(b)",
  },
  early_bird: {
    title: "Early Bird rights",
    body: "The two-season version of Bird rights: a team over the cap can re-sign its own free agent for up to 175% of his prior salary (or 105% of the league-average salary, if greater), on a deal of at least two seasons.",
    cite: "2023 CBA · Art. VII §6(b)",
  },
  non_bird: {
    title: "Non-Bird rights",
    body: "The one-season version: an over-the-cap team can re-sign its own free agent, but only up to 120% of his prior salary (or 120% of the minimum). Enough for role players, useless for a star raise.",
    cite: "2023 CBA · Art. VII §6(b)",
  },
  cap_room: {
    title: "Cap space",
    body: "Room below the salary cap. Teams with room sign free agents directly and can absorb incoming trade salary into the space (plus a small $250k cushion) without sending matching salary back.",
    cite: "2023 CBA · Art. VII",
  },
  ntmle: {
    title: "Non-Taxpayer Mid-Level Exception",
    body: "The full MLE (9.12% of the cap, up to 4 years) for over-the-cap teams that stay below the first apron. Spending past the taxpayer portion — in dollars or years — hard-caps the team at the first apron for the rest of the season, and later moves must stay under that ceiling.",
    cite: "2023 CBA · Art. VII §6(e)",
  },
  tpmle: {
    title: "Taxpayer Mid-Level Exception",
    body: "The smaller MLE for teams over the first apron (up to 2 years). Using it hard-caps the team at the second apron for the season. It also gives up every move the first apron controls, even under that line: the full MLE, the bi-annual, expanded matching in trades, and signing a player released from a contract above the full MLE. Teams over the second apron get no MLE at all.",
    cite: "2023 CBA · Art. VII §6(f), §2(e)(2)(iii)(B)",
  },
  room_mle: {
    title: "Room Mid-Level Exception",
    body: "A small exception (5.678% of the cap, up to 3 years) for teams that used cap room: after spending their space, they still get this to add one more mid-priced player.",
    cite: "2023 CBA · Art. VII §6(g)",
  },
  bae: {
    title: "Bi-Annual Exception",
    body: "A small exception (3.32% of the cap, up to 2 years) usable only every other season, and only by teams below the first apron. Using it hard-caps the team at the first apron.",
    cite: "2023 CBA · Art. VII §6(d)",
  },
  minimum: {
    title: "Minimum exception",
    body: "Any team, at any payroll, can sign players to the league minimum (scaled by years of service). It's the only signing tool that never hard-caps you — which is why deep-apron contenders live on minimums. Bonus fine print: a vet with 3+ years of service on a ONE-year minimum counts on the cap, tax, and aprons only at the 2-year minimum — the league reimburses his team the difference.",
    cite: "2023 CBA · Art. VII §6(i), §3(f)",
  },

  // ---- cap-sheet numbers ---------------------------------------------------
  committed_salary: {
    title: "Committed salary",
    body: "The guaranteed salary a team has on the books for a season. Your own free agents' cap holds pile on top until re-signed or renounced — holds eat cap ROOM, but apron and tax status are measured on signed salary alone (the CBA excludes Free Agent Amounts from apron math). That's why a team can have no space yet still be under the aprons.",
    cite: "2023 CBA · Art. VII §1, §2, §4(d)",
  },
  max_salary: {
    title: "Maximum salary",
    body: "A player's max is a share of the cap set by experience: 25% with 0–6 years of service, 30% with 7–9, 35% with 10+. A team re-signing its own player can always offer at least 105% of his previous salary, even past those lines.",
    cite: "2023 CBA · Art. II §7",
  },
  yos: {
    title: "Years of service",
    body: "Seasons on an NBA roster. It sets a player's minimum salary, his maximum-salary tier (25/30/35% of cap), Bird-rights eligibility, and which special rules apply — like the Gilbert Arenas cap on offer sheets to 1st/2nd-year restricted free agents.",
    cite: "2023 CBA · Art. II",
  },
  raises: {
    title: "Raises",
    body: "Multi-year deals step up from the first-year salary: 8% annual raises when a team re-signs its own free agent with Bird or Early-Bird rights, 5% for everyone else (outside signings, cap room, exceptions). That first-year number is what all the rules test.",
    cite: "2023 CBA · Art. VII §5",
  },

  team_floor: {
    title: "Minimum team salary",
    body: "Teams must spend at least 90% of the cap each season. Finish below the floor and the shortfall is paid out to the roster anyway — so tanking saves face, not money. Over the Apron flags any sheet sitting under the line.",
    cite: "2023 CBA · Art. VII \u00a72(b)",
  },

  buyout: {
    title: "Buyout",
    body: "A waiver the player agrees to pay for. He and the team amend his contract so that he gives back some of what he is still owed, and the team waives him right away. Many players give back about what a minimum contract with the next team will pay them, so they come out even. Only money he hasn't earned yet can go. The team keeps the rest as dead money, and can't sign him again until a year after he is let go or the July 1 after the contract's last season, whichever is later. In a plain waiver he gives up nothing.",
    cite: "2023 CBA · Art. II §3(p); Art. VII §7(d)(5)",
  },
  dead_money: {
    title: "Dead money",
    body: "Salary still owed to a player the team waived. It stays on the cap sheet — counting against the cap, tax, and aprons — even though he's gone; the stretch provision can spread it over twice the remaining years plus one. You can't trade a cap charge, and he isn't your free agent.",
    cite: "2023 CBA · Art. VII \u00a77(d) (stretch)",
  },

  // ---- trade rules ---------------------------------------------------------
  matching: {
    title: "Salary matching",
    body: "In a trade, each over-the-cap team's incoming salary is capped by a formula on its outgoing salary — expanded bands (200% + $250k on small salaries, outgoing + ~$9.1M in the middle, 125% + $250k on big ones) for teams below the first apron, and a strict 100% for teams above it. The middle figure is the CBA's \"$7.5M\" grown with the cap since 2023-24. Each team in a trade is judged under its own band, and one that stays under the first apron can match its players in parts.",
    cite: "2023 CBA · Art. VII §6(j)(1)(iv)",
  },
  tpe: {
    title: "Traded-player exception",
    body: "When a team trades a player away without taking equal salary back, it can keep a credit — a TPE — good for one year, to absorb an incoming player without salary matching. The catch: a TPE from a past season can't be used if it would leave the team above the first apron, and using one hard-caps the team there (a TPE minted this offseason dodges that until next year). One that came from a sign-and-trade can't be used above the second apron. Your biggest usable TPE is applied automatically when a trade needs it.",
    cite: "2023 CBA · Art. VII §6(j)(1)(i); §2(e) rows F and J",
  },
  hard_cap: {
    title: "Hard cap",
    body: "Certain moves — using the full MLE or BAE, taking back extra salary under expanded matching, acquiring a player by sign-and-trade, signing a waived player whose prior contract topped the mid-level, combining salaries in a trade to drop through the second apron, or sending cash in a trade — freeze a ceiling (first or second apron) the team may not cross for the rest of the season, for any reason. The ceiling is tested against apron salary, not cap holds. Your hard cap sticks across moves: a trade today can kill a signing next week, and vice versa.",
    cite: "2023 CBA · Art. VII §2(e)",
  },
  trade_bonus: {
    title: "Trade bonus",
    body: "Money some contracts pay a player if he is traded, often called a trade kicker: up to 15% of what he has left to earn, not counting option years, so in season it shrinks by the day. It is spread over the guaranteed seasons left, and this season's share goes on the salary of the team getting him. It can't take him over his maximum salary, it is paid once, and he can waive it to make a trade work.",
    cite: "2023 CBA · Art. XXIV §2(a); Art. VII §3(b); Art. II §7(f)",
  },
  no_trade: {
    title: "Trade restriction",
    body: "The CBA freezes recently signed players: a free agent can't be traded until December 15 or three months after signing, whichever is later (January 15 for a big Bird re-sign), a draft pick for 30 days, and a veteran extension beyond extend-and-trade limits for six months. A player acquired by trade can be dealt again right away, but not combined with other salaries for two months. Switch the trade board to the deadline to see who's free by then.",
    cite: "2023 CBA · Art. VII §8(d)–(f), §6(j)(4)",
  },
  not_guaranteed: {
    title: "Not fully guaranteed",
    body: "Some of this season's salary isn't his yet. Waived now, he is owed what he has earned so far or the part that was guaranteed, whichever is more. Traded now, he counts for that same amount in what his team sends out, though the team getting him takes on the whole salary. A contract still on a roster on January 10 pays in full, and a waiver takes two days, so January 7 is the last day to waive him for less.",
    cite: "2023 CBA · Art. VII §6(j)(6); Uniform Player Contract ¶16(a)(iii)",
  },
  trade_veto: {
    title: "Trade veto",
    body: "A few players have to agree to any trade: one with a no-trade clause, one whose offer sheet was matched (for a year, and never to the team that made the offer), and one who re-signed for a single season and will have Bird rights when it ends. The board lets you make the trade; in real life it needs his yes.",
    cite: "2023 CBA · Art. VII §8(b); Art. XI §5(j)",
  },
  cap_hold: {
    title: "Cap hold",
    body: "A placeholder charge (a multiple of last year's salary, by Bird status) that a team's own free agent occupies on its books until he re-signs, is renounced, or signs elsewhere. Holds keep teams from spending the same dollar twice: you can't use \"his\" room and then re-sign him with Bird rights. Renouncing clears the hold but forfeits the Bird rights.",
    cite: "2023 CBA · Art. VII §4",
  },
  rfa: {
    title: "Restricted free agent",
    body: "A free agent whose team gave a qualifying offer, earning the right to match any offer sheet he signs. Match and you keep him at the rival's terms (but can't trade him without his consent for a year); first-to-second-year players are further capped by the Gilbert Arenas rule.",
    cite: "2023 CBA · Art. XI §5",
  },
  picks: {
    title: "Draft-pick trading",
    body: "Teams may trade firsts up to seven drafts out, but the Stepien rule bars leaving yourself without a first-round pick in consecutive future drafts. The board tracks pick ownership across your move list, so a pick you dealt two trades ago still counts against you. A first your team already owes away in the real world never appears here — it isn't yours to trade, and its year counts as uncovered.",
    cite: "NBA rule (Stepien); 2023 CBA · Art. VII",
  },
  trade_value: {
    title: "Apron Value",
    body: "Each player's on-court value on a 0-100 scale where 50 is replacement level and the high 90s are league-best. It blends box-score production with on-court impact from lineup data, and during the season it moves with this season's play. Hover shows the uncertainty band, tier, and components. It's a talent gauge, not a contract measure — matching and the aprons handle legality.",
    cite: "overtheapron.com/accuracy",
  },
  projected_standings: {
    title: "Projected standings",
    body: "Each team's projected net rating and win total from its current roster, ranked within its conference. It comes from the projected rotation, reported injuries and age. It doesn't model coaching, chemistry, or playoff translation. For odds that also count each team's results so far, see the season simulator.",
    cite: "overtheapron.com/standings",
  },
} as const;

export type TermKey = keyof typeof GLOSSARY;
