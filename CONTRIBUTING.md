# Over the Apron: working notes for contributors

An NBA trade and signing checker built on the 2023 collective bargaining
agreement. Live at overtheapron.com. `README.md` says what it does; this file
says how to change it without breaking it.

## Layout and commands

```
packages/cba-engine   The rules. Pure TypeScript, no I/O, no dependencies.
packages/data         League data as JSON, and the scripts that refresh it.
apps/web              The Next.js app (app router). lib/league.ts is the root
                      of the data graph: feed rows in, BASE_CONTRACTS out.
```

```bash
pnpm -r test                                # engine + app suites; must pass before any commit
pnpm -r typecheck
pnpm --filter @apron/web dev                # http://localhost:3000 (the preview config uses 3100)
pnpm --filter @apron/data refresh           # transactions, scores, stats, injuries, rebaseline, tests
pnpm --filter @apron/data refresh:full      # ...and the Spotrac outside check (~62 Firecrawl calls)
pnpm --filter @apron/data indexnow          # after a deploy is live: tell Bing which pages changed
```

The scrapers read `FIRECRAWL_API_KEY` from the environment or `~/.env`.

## State machines

Each of these is one named type with its transitions in one place. If a change
needs a new state, add it to the type; do not add a boolean beside it.

| Machine | Type | Lives in | States | Saved anywhere? |
|---|---|---|---|---|
| League year | `LeaguePhase` | `packages/cba-engine/src/constants/calendar.ts` | offseason → camp → pre_dec15 → dec15_to_deadline → post_deadline → postseason | No. A function of the date. |
| Trade timing | `TradeTiming` | same file, `tradeTimingOn` | offseason, pre_dec15, dec15_to_deadline, post_deadline | No. Derived from a trade's `date`. |
| Session source | `SessionSource` | `apps/web/lib/store.ts` | unhydrated → own or shared; shared → forked; shared or forked → own | The moves are (`MOVES_KEY`, `MOVES_BACKUP_KEY`). |
| Board overlay | `Overlay` | `apps/web/components/OffseasonSim.tsx` | none, shortcuts, share, finder, recap, sign, extend, waive, released | No. |
| Trade day | `TradeDay` | `apps/web/lib/trade-share.ts` | today, deadline | In a share link (`d` in the `?t=` token). |
| A session move | `Move` (by `kind`) | `apps/web/lib/league.ts` | trade, sign, sign_trade, renounce, extend, waive | Yes: localStorage and `?gm=` links. |
| Home headline | `HomeSeason` | `apps/web/lib/phase.ts` | offseason, trade_season, stretch_run, draft | No. Derived from `LeaguePhase`. |

Rules that follow from them:

- **A league date is written once**, in `CALENDAR_2026_27`
  (`packages/cba-engine/src/constants/2026-27.ts`). Code asks `leaguePhaseOn`,
  `isRegularSeason`, `tradeTimingOn` or reads `CALENDAR.tradeDeadline`; it does
  not compare against a date literal. Next season is a new calendar object.
- **Anything a rule decides by date takes the date.** `validateTrade` reads the
  timing bucket off `trade.date`; pass the date, not just the bucket. An
  undated trade treats every dated freeze as permanent.
- **A player is on the team the feed last sent him to.** The signed-deals
  passes put a signee on the team he signed with, then on the team a later
  trade row sends him to (`TRADED_AFTER_SIGNING`, `league.ts`). July signees
  can be traded from Dec 15, and the first one was, on Dec 16, 2026.
- **A replay of a trade starts the day before it.** `rewind` puts a traded
  player back on his old team at his old salary, without the trade bonus the
  trade paid and without the two-month wait it started. A card that finds
  either already there is judging the trade against its own result.
- **A freeze has a date.** `restriction` text with no `tradeableFrom` never
  lifts. Session moves stamp both (`freeAgentFreeze` and friends in
  `league.ts`), the same way `stampTradeEligibility` does for the feed.
- **One surface over the board.** Open one with `setOverlay({ kind })`; it
  replaces whatever was open.
- **A stretch depends on the day it is elected** (Art. VII §7(d)(6)(i)).
  Through Aug. 31 it takes in this season. After that this season's salary
  stays and only the seasons after it are spread, so a contract in its last
  season has nothing to stretch. `stretchOn` in the engine decides it, and
  `computeWaive` takes the sheet too, because the 15% limit counts everyone
  the team has waived.
- **A contract that ends in an option can be extended two ways**
  (`extensionRoutes` in the engine): from its end, with the option picked up,
  or from the option season, with the option turned down as part of the deal
  and at least two new seasons (Art. VII §7(a)(2)(iii)). In season only the
  second can start next season. A move says which with `overOption`.
- **What a season owes a player depends on the day** (`guarantees.ts` in the
  engine). Until it is guaranteed in full he is owed the guaranteed part or,
  for this season, what he has earned if that is more. `securedSalary` is the
  one place that is worked out; a waive on the board, a real release and a
  trade all read it. A contract terminated from Jan. 10 pays the whole season
  and a waiver takes two days, so Jan. 7 is the last day to waive a player for
  less (`seasonGuaranteedFrom`).
- **The team sending a player counts only that much of him** (Art. VII
  §6(j)(6)); from Jan. 8 it counts all of him, and after the season the lesser
  of this salary and what next season guarantees. `outgoingTradeSalary` takes
  the trade's date, and an undated trade counts everything. The team getting
  him, both teams' payrolls and cap room always use the whole salary. On
  Dec 26, 2026 it blocked 459 of the 3,375 legal one-for-one trades of the 25
  players it applied to, and made none legal.
- **A signing takes its date too.** Pass `...exceptionClock(moves, team)` to
  `spendingPower` and `validateSigning`, not a bare `consumed`: after the
  trade deadline an unused mid-level or bi-annual is smaller by the day
  (Art. VII §6(n)(4)), and the engine needs the day to size it.
- **A team's side of a trade is not one sum.** Each exception replaces "one
  (1) or more Traded Players with one (1) or more Replacement Players" (Art.
  VII §6(j)(1)(iv)), and a team can use several in one trade. `splitSide`
  (`packages/cba-engine/src/matching.ts`) finds the fewest parts that work,
  and `validateTrade` tries it when one sum fails, or when one sum would
  combine a player acquired inside two months. It takes the expanded
  exception, so the team has to finish under the first apron and is capped
  there (row E). The summary lists the `pieces`, and every card and the board
  say which players were matched for which. `Trade.oneSum` turns it off, for
  a caller that has something cheaper to try first; it is never a ruling. On
  Dec 21, 2026, over 24,000 random trades, it made 326 legal that had read
  Blocked and none the other way.
- **A trade bonus is worked out for the day of the trade** (`tradeBonusOn` in the
  engine, Art. XXIV §2(a)). It is a share of the base compensation he has still
  to earn, option years left out, spread over the guaranteed seasons and
  stopped at his own maximum. Who has one is `trade-bonuses.json`, 41 of them.
  A bonus in an extension counts from the day the extension is signed
  (§2(a)(iv)); Hoops Rumors' list sets those apart as not in effect until the
  extension starts. A trade books it once and marks the contract
  (`tradeBonusPaid`, `bonusInSalary`).
- **A buyout is a waive with an amount.** The waive move's `buyout` is what the
  player gives back, taken off each season in proportion to what is still
  protected and unearned (Art. VII §7(d)(5)(i)), never off a trade bonus already
  paid. The team can't sign him again until the later of a year from that day
  and the July 1 after the contract's last season (§7(d)(5)(ii)); after a plain
  waiver it can. The sheet opens on `usualGiveBack`, what a minimum with his
  next team would pay him from the day he clears waivers. That is the reported
  norm, and to the dollar what Kyle Lowry (Feb 2024) and Caldwell-Pope (Jul
  2026) gave back. With more than one season owed there is no norm, and the
  sheet doesn't claim one.
- **After a buyout the board says who can sign him** (`ReleasedDrawer`, the
  overlay's `released`). `signingMarket` (`apps/web/lib/buyout.ts`) is the one
  list of thirty teams, for the board's sheet and for the buyout post. He signs
  from the day he clears waivers (`signableFrom`), and a sign move keeps that
  day (`on`), because a minimum is paid by the day.
- **§8(h) names one team**: the one that traded him to the team that let him go,
  and nobody further back. Mike Conley went from Minnesota to Chicago to
  Charlotte in February 2026, was waived, and signed with Minnesota again.
- **The trade finder looks as far as the board will let you go.** It tries one
  sum first, then up to three more players from the seller's whole roster, then
  the exceptions the board would use. It holds both teams to a standing hard
  cap and checks only the two teams' contracts. Until Dec 30, 2026 it tried two
  of the seller's eight cheapest players and said there was no legal trade for
  Andrew Wiggins, which the board allowed.
- **A trade can spend a signing exception.** `judgeWithExceptions`
  (`league.ts`) is what the board and `ruleOnBaseTrade` both call: one sum,
  then a standing traded-player exception, then the side in parts, then the
  room mid-level, the
  non-taxpayer mid-level or the bi-annual, in that order, taking whole
  contracts by assignment (Art. VII §6(d)(1), §6(e)(1), §6(g)(1)). `assignmentSlots` sizes those with the same `spendingPower` call
  the signing drawer makes, and a trade move records its `exceptionUse` so a
  later signing sees less of the exception.
- **A trade exception is tried when the salaries match and can't be added
  up, too**: a player acquired inside two months, a team over the second
  apron, a team that takes back more than it sends and would finish over the
  first (since Dec 26, 2026; Cleveland's exception for Max Strus was the
  case). Until Dec 21, 2026 it was tried only when they didn't match, and
  trades that could use one read Blocked. An exception that came from a
  sign-and-trade is marked `signAndTrade` from the feed and stops at the
  second apron (row J).
- **A bi-annual used last season is gone this season** (Art. VII §6(d)(3)).
  `BI_ANNUAL_USES` (`packages/data/src/bi-annual.ts`) lists each use by season
  with its source, and `exceptionClock` carries the bar into every
  `spendingPower` call. When a team uses its bi-annual, add a row there as
  well as `consumedBae`; `biAnnual.test.ts` fails until both say so. Next
  season's bar then follows from the list.
- **A team that has used its taxpayer mid-level gives up rows A through F**
  (Art. VII §2(e)(2)(iii)(B)): the full mid-level, the bi-annual, a
  sign-and-trade for another team's free agent, a player released in season
  from above the mid-level, expanded matching, and last season's trade
  exceptions, at any payroll. `leagueData(contracts, moves)` carries who used
  it and since when (`taxpayerMidLevelUses`), from `taxpayerMidLevel` in
  `feed-team-state.json` and the session's own signings, so pass the moves.
  When a team uses one, file `consumedTpmle` and `taxpayerMidLevel` together;
  the schema asks for both. Three teams had by Dec 30, 2026: Golden State,
  Minnesota and Phoenix. Row C is not enforced on the board; sign-and-trades
  are over until July.
- **A contract at the taxpayer amount can be the full mid-level.** A team uses
  the taxpayer one only if it finishes over the first apron (Art. VII
  §6(f)(1)). Under it, two seasons or fewer at no more than that amount is part
  of the full mid-level, and turns into the taxpayer one only if the team goes
  over later (§6(f)(5)). File those as `consumedNtmle` with
  `midLevelWithinTaxpayer`, with the second apron as the hard cap;
  `taxpayerMidLevelUses` watches the session for the team going over. Check the
  payroll on the day the contract was filed, not the day it was reported.
  Marcus Smart's was reported on Jul 1, 2026 as the taxpayer mid-level and
  filed on Jul 10, after Houston had traded Finney-Smith. For part of Dec 30
  the board read it as the taxpayer one: it said the Rockets couldn't sign
  Draymond Green after a buyout and blocked 643 of their one-for-one trades.
  All of that was wrong.
- **The taxpayer mid-level needs the team to finish over the first apron**
  (Art. VII §6(f)(1)), so a team capped there has none. `mechanismReach`
  (`league.ts`) is what a team could pay with any one mechanism; every list of
  a team's tools asks it.
- **Why a team can't sign a released player is one list**, `signingBars`
  (`apps/web/lib/released.ts`): row D's payroll test, the taxpayer mid-level,
  and the team that traded him to the one that waived him (§8(h)), bought him
  out (§7(d)(5)(ii)) or stretched him (§7(d)(6)(iii)(B)). The signing list, the
  signing sheet, the buyout post and the team pages all read it. A player
  waived on the board is a free agent for the others (`allFreeAgents`). The
  feed starts in June, so §8(h) can't see a trade made before that.
- **The free-agent list is a function of the day.** `freeAgentsOf(contracts,
  today)` adds a player released in season once he clears waivers, and
  `isRowDSigning` says when signing him caps a team at the first apron.
- **Storage keys** are in `apps/web/lib/storageKeys.ts`. What is saved in
  people's browsers has to keep loading: adding an optional field to `Move` is
  fine (teach `moveGuard.ts` about it), renaming or removing one is not.
  Old `?t=` and `?gm=` links must keep decoding.

### Made explicit in November 2026

Each of these was on the list below until it had one place to live:

- **A block the engine doesn't raise is typed.** The Stepien rule, a standing
  hard cap and the sign-and-trade rules reach the verdict as `ExtraBlock`
  (`apps/web/lib/verdict.ts`), each with its `kind`. Nothing reads a sentence
  to find out what it is; `tradeFix.ts` switches on the kind.
- **A trade with no session behind it has one ruling.** `ruleOnBaseTrade`
  (same file) is what the share card, its unfurl image and the admin desk all
  call: the engine, then the exception auto-fit, then Stepien, then real hard
  caps. `verdictAgreement.test.ts` fails if two of them disagree.
- **A hard cap's level and line convert in one place**: `hardCapLine`,
  `hardCapLevelOf`, `hardCapOrdinal` in `league.ts`. Don't compare a line
  against `C.firstApron` to learn which cap it is.
- **The move ledger is re-judged whenever it changes.** `auditLedger`
  (`apps/web/lib/ledgerAudit.ts`) replays it and reports what no longer
  holds; the moves bar shows it. It only reports what it can show: a trade the
  engine blocks on every day it could have been made, a player on no roster,
  a team left over a hard cap or the roster limit. A trade move records its
  `day` so it is re-judged on the day it was made.
- **A desk filing is all of its files or none.** `writeJsonAll`
  (`apps/web/lib/admin/files.ts`) validates every file before touching one and
  puts back what it swapped if a later swap fails.

### Still implicit (known, left alone on purpose)

Each is a place to be careful, and a candidate for the same treatment:

- **Which freeze a feed contract carries** is chosen by regular expressions over
  `restriction` text in `stampTradeEligibility`. The curated strings live in
  the data files; an enum would mean migrating them.
- **The board, the news replay and the trade finder still assemble their own
  verdicts.** They judge against session or replay state, which
  `ruleOnBaseTrade` does not take. The board's blocks are typed; the other two
  raise none of their own.
- **A team that signs and trades its own free agent is not capped at the
  second apron** by what it takes back for him (row J). The board's
  sign-and-trade caps the sender only by row E. It can't come up in season:
  sign-and-trades are over until July.
- **A small mid-level signing made on the board caps the team at the first
  apron.** Under §6(f)(5) it could still go over and be treated as the taxpayer
  one. Only a contract in the feed (`midLevelWithinTaxpayer`) works that way.
- **The row-E trigger is derived three ways** (engine, session replay, docket).
- **A signing is not re-judged by `auditLedger`** beyond the hard cap and the
  roster limit: which exception paid for it is the drawer's choice, and the
  replay does not second-guess it.
- **Feed-derived player status** (option pending or declined, camp invite,
  two-way, 10-day, released, claimed) is a set of module-level maps built by
  parsing transaction prose in `league.ts`. Highest risk in the repo to touch;
  a dozen suites pin it. `TERMINATED` (what a released player's contract paid)
  is the newest of them.

## Data

- A fact enters through the feed (`transactions.json`), a correction file
  beside it (`feed-corrections.json`, `tpe-corrections.json`,
  `manual-moves.json`), or the structured pick ledger
  (`pick-rights-2026.json`). Every correction carries its evidence in a `why`.
- **A trade that is agreed and not official is in `pending-trades.json`.**
  Spotrac files a trade as done on the day it is reported. While it is listed
  there its rows are held out of `TRANSACTIONS`, nobody moves, and the home
  page and `/transactions` show it as agreed. Look for word that it is
  official at each refresh and move `checked`; `buyoutRules.test.ts` fails when
  that is more than two days behind the data, or when Spotrac's team pages show
  the players moved. When it is official, delete the entry, and correct the
  date with `newDate` in `feed-corrections.json` if Spotrac's is the day it was
  reported. Golden State's for Anthony Davis, Dec 29, 2026, is the first.
- **A release belongs to a player and a team.** `releasesOf` and `releaseBy`
  (`league.ts`) keep what each team's row says: stretched, bought out, what it
  leaves behind. DeRozan was let go twice in 2026-27, and read by name alone
  Denver's buyout took Sacramento's terms.
- **A waived player who signs again needs two things checked.** His old
  team's charge has to survive the signing: a player who signs is no longer
  read as released, so the waiver row must state the dead cap ("leaves behind
  $5.3907 million in dead cap", as Kevin Porter Jr.'s does). And the new
  salary may set some of it off (Art. XXVII): add him to `set-offs.json`, or
  to its `notApplied` list with the reason, usually a buyout. `setOff.test.ts`
  fails until he is in one of them. A set-off comes off after the regular
  season it was earned in.
- **A scraped page is read by what its columns are called, and checked
  against itself.** Spotrac redesigned three pages in three weeks (Nov 20,
  Nov 21, Dec 7, 2026) and each time a reader fitted to cell positions in
  Firecrawl's markdown matched nothing. All three are now read from the
  page's HTML: `html-tables.mjs` finds each table and names its columns from
  its own header row, and a reader asks for a column by name. Each reader
  then holds its reading to something the page supplies, and refuses the page
  when it fails, saying what failed:
  - `parse-team-page.mjs`: the rows add up to the totals the page prints.
  - `parse-apron-tracker.mjs`: thirty teams, and apron salary plus room is
    the same apron line in every row.
  - `parse-transactions.mjs`: every row of the table comes out as a
    transaction, in the form the feed already holds.
  - `parse-trade-exceptions.mjs` (the fourth, Dec 18, 2026): every row of
    the table comes out as an exception, with a team, an expiry, and no more
    left than it arose at.
  - `parse-upcoming.mjs` (the fifth, Dec 26, 2026): every row of every month's
    table comes out as a decision, and its weekday agrees with its date. The
    page prints no year, so the weekday is what gives it one.

  Basketball-Reference's schedule is held to itself the same way
  (`season-games.mjs`): 82 games a team once the NBA Cup final is set aside,
  and each record counted from the scores is the one in its ratings table.
  The final is marked like the Cup games that count, so it is told by being
  both teams' 83rd.

  Pulled pages are cached outside the repo (`$TMPDIR/apron-spotrac-pages`,
  `spotrac-page.mjs`), so a reader is fixed and re-run with `--offline`
  against pages already paid for, and the team-page run stops after three
  unreadable pages. When a page changes: run the scraper once, read what it
  refused and why, fix the reader, re-run with `--offline`. The direct
  fetches (scores, stats, injuries) retry a dropped connection
  (`retry-fetch.mjs`).
- **A league ruling is data, and the sheet follows it.** `league-rulings.json`
  holds one record per ruling. A `pick_forfeiture` changes the pick ledger;
  a `contract` penalty (`AMENDED_CONTRACTS`) ends the player's contract where
  the league ended it, bars it from trade with no date, and books what stays
  on the team's sheet as dead money (`applyAmendedContracts`). Gary Trent
  Jr.'s, Dec 19, 2026, is the first. `signings.json` keeps the contract he
  signed.
  Milwaukee let him go on Dec 25 and Portland signed him that night: the
  Bucks' row is then dead money for this season with the league's charges on
  the end of it, and the release row states the $15.2 million. A release and a
  signing on one day are two contracts when the teams differ.
- **An extension goes on the contract sheet by hand**, in
  `contracts-2025-26.json`: the seasons, the option on the last one, and a
  `restriction` when it is past extend-and-trade limits. The feed's row alone
  changes nothing on a player who is already signed. McDaniels's and
  Ighodaro's (Oct 19, 2026) went two months without it, and the board let both
  be traded at the deadline. `dataIntegrity.test.ts` now fails until a new one
  is written, and `tradeEligibility.test.ts` holds the freezes to Hoops
  Rumors' published list. Check the day against NBA.com's transaction log;
  Spotrac dates a row by the report. "Rookie Scale" in a row is Spotrac's
  word: only a first-round pick can have one.
- **An option is on the sheet, with who holds it** (`guarantee`, and
  `guaranteed` when only part of it is). It decides what a waived player is
  owed: a team option nothing, a player or mutual option all of it. Where one
  comes from depends on the contract:
  - signed before July, or an extension: by hand in `contracts-2025-26.json`;
  - signed since July: the signing row's "includes 2027-28 Player Option"
    (`applySignedOptions`). A row that leaves it out is completed in
    `fa-overrides.json` (`option`), and one with the wrong holder is corrected
    in `feed-corrections.json`, each with its source;
  - a first-round pick: his four rookie-scale seasons are written out in
    `rookies-2026.json`, the last two team options. The second-round
    exception's last season always is one (Art. VII §6(k)(1)).

  `options.test.ts` holds 2027-28 to Hoops Rumors' published list, name and
  dollar, and the later ones to Basketball-Reference's table and the signing
  rows. A new option fails it until it is added there. The tracker's amount
  for an option is what is guaranteed of it, not its salary.
- **A season that isn't fully guaranteed is in `guarantees.json`**: how much
  is, the day the rest will be, and the source. `markGuarantees` puts it on
  the sheet as `partial` or `non_guaranteed`. A minimum signed in season is
  non-guaranteed without an entry. Team options need none. A player the
  tracker lists who is guaranteed goes in `notApplied` with the reason.
  `guarantees.test.ts` holds this season to Hoops Rumors' published list, every
  tracker date to an entry or a reason, and every contract to Art. II §4(i):
  the guaranteed share can't rise from one season to the next. Hoops Rumors
  leaves an amount off its list once the player has earned more than it. Four
  first-round picks' 2027-28 salaries and one 2026-27 one are below full on
  SalarySwish alone; they were left as guaranteed.
- **The seasons after next follow from the first two.** Spotrac's pages give a
  deal's salary for this season and next. `seasonsAfter` (`league.ts`) works
  out the rest of a deal the feed gives as a total: the same raise every
  season, no season under the minimum for the service he will have by then,
  and the reported total to say whether that is right. A deal with uneven
  raises needs its later seasons filed, in `fa-overrides.json` (`seasons`,
  with the source in `why`); `laterSeasons.test.ts` fails and names it until
  they are. Until Dec 26, 2026 the later seasons were scaled to hold the
  total. That and some hand estimates left 39 players with a season off by
  more than a few dollars, Bam Adebayo by $698,208 and Austin Reaves by $2.4
  million. A row that was not laid out from a total (`LAID_OUT`) keeps its own
  seasons.
- **A minimum contract follows the scale for the year it was signed**
  (`minimumScale` in the engine's constants, four seasons by years of
  service), not 5% raises. So does a second-round-exception contract, after
  its first season or two (Art. VII §6(k)). Next season's constants need a new
  scale.
- **Years of service count seasons on a roster, not seasons played** (Art. I
  §1(iiii)). `experience.json` is scraped from last season's roster pages and
  finished by hand, and a re-scrape writes over the hand part.
- **A trade bonus lands on the guaranteed seasons** (Art. VII §3(b)(2)), so
  `applyFiledSalaries` puts it on each later season by the share of it that is
  guaranteed.
- **What the deadlines page lists is worked out, not printed as pulled**
  (`apps/web/lib/upcoming.ts`). The options are the sheet's, at their salary
  and the day the agreement sets (June 29, or Oct. 31 on a rookie scale
  contract), and so are the guarantee dates it has, with what is guaranteed
  until then. The tracker gives the other dates; the team is the sheet's, an
  option the feed shows decided is dropped, and so is a waived player or one
  who has extended since July. The pull is part of the refresh.
- **A trade bonus is paid once** (Art. XXIV §2(a)(vi)). When the sheet books
  one a trade paid, it takes the bonus off the contract; `rewind` puts it
  back when it undoes that trade.
- **A 10-day stays on the books of the team that paid it** when the player
  signs somewhere else (`PAST_TEN_DAYS`).
- **A tracker can lose a row, and the sheet reads one of its files.**
  `spotrac-cap-hits-*.json` is an input: a player's filed salary and
  incentives come from it. If a guaranteed figure on file is on no Spotrac
  page at all, the scraper keeps it and stamps `carriedFrom`, and the
  comparison names the player in `DROPPED_BY_THE_PAGE`
  (`externalCapCheck.test.ts`) with the reason. That test fails the day the
  page lists him again or the feed shows a waiver or trade, so the entry
  cannot outlive its reason. Jordan Goodwin, Dec 8, 2026, was the first;
  Spotrac listed him again by Dec 11.
- **A short page keeps what a trade cannot change.** When a team page gives
  cap hits only, a player who arrived by trade takes his base salary and
  incentives from his old team's last full page, and this page's cap hit. A
  hit above his base is his trade bonus, and the sheet books it
  (`applyFiledSalaries`, which records it in `ADOPTED_FILINGS` as
  `tradeBonus`).
- **Outside trackers are leads, not answers.** Adopt a figure when reporting
  or the agreement's arithmetic supports it; otherwise name the disagreement
  in the test that compares the two (`externalCapCheck.test.ts` keeps each one
  with a reason and a ceiling).
- Two pick files exist. `draft-picks.json` is RealGM's ledger as scraped;
  `pick-rights-2026.json` is the structured one the board reads. A re-pull
  rewrites only the first, and `pickLedgerAgreement.test.ts` fails when they
  disagree about who holds an outright pick. Fix the structured ledger, with
  the trade in `source`.
- **The tradeable drafts are written once**: `TRADEABLE_DRAFT_YEARS` in
  `packages/data/src/pick-encumbrances.ts` (the app's `PICK_YEARS` is that
  list). Seven drafts, and the window moves a year when a draft ends: 2027
  through 2033 in 2026-27, 2028 through 2034 next season. It sat at 2032 for
  five months after the 2026 draft because nothing said to move it.
- **Every team's hard cap is checked against two outside lists**: Spotrac's
  team pages (`externalCapCheck.test.ts`) and Hoops Rumors' hard-cap article
  (`feedState.test.ts`, re-read on Nov 14, 2026). When they disagree, the
  arithmetic of the move decides, and the loser is named in the test.
- **How long a player is out comes from four places, in this order**
  (`scripts/injury-timeline.mjs`): a reported return filed in
  `injury-returns.json`, the timeline in the injury report's own sentence, how
  many games the NBA's official report shows he has missed
  (`injury-absences.json`), and what has happened to players in his position
  (`injury-calibration.json`). Each row of `player-injuries-2026.json` says
  which (`basis`), the games out of his own team's games left, and the game he
  is back for (`back`). Nobody listed out is ever read as available: until
  Dec 23, 2026 a player whose week or date had run out was, and eighteen were,
  Anthony Edwards and Cade Cunningham among them.
  - **The official report is a PDF a day** (`injury-report-pdf.mjs` fetches,
    `parse-injury-report.mjs` reads; it needs poppler's `pdftotext`). It names
    everyone out of each game and with what, so it counts the games missed, and
    it adds players the Basketball-Reference list leaves out: seven on Dec 30,
    2026, LeBron James and Joel Embiid among them. A team that hasn't filed is
    not a healthy one. Pulled PDFs are cached in `$TMPDIR/apron-injury-reports`.
  - It decides only for a player with no date whose injury is short of a tear,
    a break or an operation. `calibrate-absences.mjs` fits it on every absence
    of 2025-26 and scores it on this season, on every day this repo pulled the
    list: 2.87 games wrong a player, where the rules before it were 3.35 and
    what the site had published was 4.57. For the players it decides, 3.39
    against 4.53. For a date that has passed it was worse (8.4 against 5.7), so
    those keep the 16 days.
  - An operation with no timetable is filed with `"back": "operation"`.
  - **A limit is not an estimate.** "Confident he is back before the deadline",
    "at least two weeks" and "re-evaluated in three" each give one end of a
    range. File the likely day between the reports, and say which they were.
    Jimmy Butler was down for 21 more games for part of Dec 30, 2026 because
    the deadline was filed as his day; the reporting was mid-to-late January.
  - When a player's row looks wrong, look at his report's wording first. If
    the reader missed something, fix it and add the sentence to
    `injuryTimeline.test.ts` as it was printed.
  - If the report has not caught up with the reporting, file the return: the
    day, the day of the report (`filed`), the source and a `why`. A
    re-evaluation is not a return. ESPN's and CBS's dates are leads, and for a
    player with no timeline they are only his next game. An entry applies
    while he is listed with that injury; a newer report with its own timeline
    replaces it; the scraper lists the ones nobody needs any more.
  - For everyone else, and a date that has passed or is close, the days are the
    median of what this repo's own pulls show (`calibrate-injuries.mjs`, 18
    pulls and 210 players from Nov 2 to Dec 23, 2026). On players it was not
    fitted on, it is wrong by 3.12 games a player where the old rules were
    wrong by 4.31. More pulls make it better: re-run it now and then.
- **Games out are a share of the games left.** The injury report counts one
  number for the league and a team can have two more, so a player out for the
  season was back for the last two games and for the playoffs, which lifted
  Oklahoma City's title odds with Ajay Mitchell. `gamesOutFromToday` takes the
  team's own count.
- A Spotrac team page and the apron tracker are compared to the dollar, so
  pull both on the same day. An in-season signing moves by a day's pay.
- Scripts stamp the local date (`scripts/today.mjs`), not the UTC one.
- Who finished a season over the second apron is a reported fact
  (`packages/data/src/second-apron.ts`, each with its source). The frozen
  first-round picks are derived from it and laid over the pick ledger.

## Page titles

Every indexable page needs its own title, description and canonical URL. A
client component (`"use client"`) can't export metadata, so it inherits the
homepage's: give it a `layout.tsx` with `generateMetadata` beside it, as
`app/team/[id]` has. `pageMeta.test.ts` keeps the thirty team pages distinct.

A title is under 70 characters, which is where Bing cuts it, and a
description 160 at most; the same test checks every one. A page that sets
`openGraph` replaces the site's, picture included, so it sets `images` too:
`cardImage` (`apps/web/lib/pageCard.ts`) is the card for an article, a term
or a team page. Each page has one `<h1>`, and it has to be in the HTML the
server sends: the homepage's is built in `OffseasonSim` before the wait for
the saved session, for that reason.

**The answer is in the page the server sends, and it comes first.** The
standings table is simulated when the site is built (`standingsOutlook.ts`),
so the page arrives with its numbers; the browser simulates only a session
with moves in it. A term page can open with a `lead` (`seo.ts`), for a term
whose searchers want today's fact before the definition: who is over the
second apron, what the minimum pays. `answersFirst.test.ts` holds both.

The projected cap for next season is `CAP_PROJECTION`
(`packages/data/src/cap-projection.ts`), a reported figure with its date. When
the league gives teams a new one, replace it there, and move `updated` on the
post that prints it.

## The rules index

`apps/web/lib/provisions.ts` lists each provision the board enforces: an
anchor, the citation, a plain-English line, and the agreement's own words. The
`/rules` page prints it, and a blocked verdict shows the entry for the rule
that blocked it (`provisionForCheck` maps an engine check to its entry). When
the engine gains a rule id, give it an entry, or `provisions.test.ts` fails.

- `text` is quoted word for word, "…" for words left out. Check it against
  `CBA.pdf` before it goes in; nothing inside the quotation marks is paraphrase.
- The trades shown beside a rule, on `/rules`, `/about` and the guide, are
  searched for in the current data (`apps/web/lib/examples.ts`), never written
  down: each must be blocked by that rule alone, in the words the board prints.
- `apps/web/lib/caseNotes.ts` holds the About page's "Where the fine print
  mattered" notes. Short, first person, plain; no account of what the code does.

## The Daily

**Off the site since Dec 21, 2026.** `DAILY_ON` (`apps/web/lib/dailyOn.ts`) is
the one switch. While it is false the Daily is in no menu and not in the
sitemap, `/daily` redirects to the board, and a refresh makes no new days;
the tests that need new days are skipped. The page, the stored days and
visitors' saved results are kept. To bring it back, set it to true and run
the build below. Five stored answers were wrong and were corrected on Dec 30,
2026: the Oklahoma City trades of Dec 8, 11, 15 and 19 were legal with a
trade exception, and Portland's of Dec 10 with the mid-level. The board had
blocked all five until its rules on both were fixed.

What follows is how it works when it is on.

`/daily` is five trades a day and the board's question about each: is it
legal, and if not, which rule stops it. One answer per trade, then the
ruling, so a day is five squares, green or red. (It launched Dec 8, 2026 as
one trade with three guesses and became five the next day.)

- **A puzzle is a ruling, not a script.** `apps/web/lib/dailyPuzzle.ts`
  searches the current rosters for a trade that `ruleOnBaseTrade` blocks for
  exactly one reason, or for none. The answer, the reason and the citation
  are the ruling's. Nothing about a puzzle is written by hand.
- **A day is five different trades**: no player twice, the answers different
  ("legal" may come up twice), easiest first, and nobody who was in the last
  three days when the rosters allow.
- **Days are stored so everyone gets the same five**:
  `packages/data/src/daily-puzzles.json`, thirty days ahead. A day that has
  come is kept as it was, by the clock and not by the data's date. The
  refresh rules every later trade again, keeps the ones that still get their
  answer (with today's figures) and replaces the rest;
  `dailyPuzzle.test.ts` fails until that has been run:
  `BUILD_DAILY_PUZZLES=1 npx vitest run lib/dailyPuzzleBuild.test.ts`.
- **The page loads no rosters.** `DailyGame.tsx` reads one stored day and
  `dailyShared.ts`, which imports nothing from `league.ts`. Keep it that way.
- A new kind of puzzle is a search in `SEARCH` and a line in `WANTED`. A rule
  an answer can name has to be in `CHOICES` and in the rules index.
- **A wrong answer says why it is wrong.** `whyNotFor` writes one sentence per
  wrong choice from the same ruling: the engine's own words where it ran that
  check and the trade passed, and otherwise the fact that makes the rule
  beside the point. A new rule in `CHOICES` needs a sentence there.
- **A team is written by name.** The engine writes codes ("DEN would
  finish"); `spellOut` turns a code into the city, and the two Los Angeles
  teams into their nicknames with the verbs made plural. The test fails on a
  code anywhere a player reads.
- **Tomorrow's trades are not in the page.** The page is rendered per request
  and sends only the day on screen. A shared result links to its day
  (`/daily?d=2026-12-09`), and `/api/og?daily=` draws that day's card with
  its first trade and no answer; a day that has not come gets today's.
- The day turns over at midnight in New York (`leagueDay`). Results are in
  the visitor's browser under `DAILY_KEY`, as the answer given to each trade
  and whether it was right.

## Ratings and projections

Every constant in a rating is a fit with a held-out score beside it, and the
test that reads the fit fails when the number and the evidence part ways.

- **A player's rating** is his last three seasons moved to his age now
  (`ageShiftBpm`), blended with this season by minutes (`multiYearBpm`), at
  a weight that depends on which way he is going (`priorMinutesAt`). The age
  line and the weights are fitted by
  `packages/data/scripts/calibrate-early-season.mjs` on five seasons of
  Basketball-Reference pages and written to `early-season-calibration.json`
  with each season scored by a fit on the other four. `earlySeason.test.ts`
  holds a re-run to that.
- **Where a player starts the season** (`startingBpm`) is 65% that and 35% the
  2025-26 impact read, and this season counts against both. Until Dec 30, 2026
  the impact read was added afterwards and labelled "this season", so a third of
  every rating never moved.
- **The night after a game costs a team 2.6 points**
  (`calibrate-rest.mjs`, `rest-calibration.json`: 6,153 games over five
  seasons, better on four of the five when each is scored by a fit to the
  others, and level on the fifth). `restedSchedule` marks each game left. It
  moves no team by more than about half a win; Denver, with 12 left against 4
  for the teams it plays, is the one it moves most.
- **Awards get a quarter of the credit they had** (`AWARD_CREDIT`). At full
  credit, up to 18 points, the 21 players with the most were 2.35 BPM worse
  than their ratings. With both changes the player error went from 2.52 to 2.41
  BPM and the teams' from 4.50 to 3.87 points a game, better from all six start
  days. No credit at all is better still for teams (3.69) and leaves the award
  winners 0.44 low. A rookie started from his own projection, not his salary, was
  no better, and was left. `BUILD_RATING_CHECK=1 npx vitest run
  lib/ratingCheckBuild.test.ts` scores the ratings again and writes
  `rating-check.json`; run it after any change to a rating.
- **Past 32 a player is aged once.** `ageMult` already takes value from him,
  so the age line gives way by that much. Change one and the other has to
  follow.
- **The team panel rates a player as the board does.**
  `projectionCalibration.test.ts` and `rosterNeed.test.ts` build each past
  season's players with the board's own aging functions. Until Dec 11, 2026
  the panel aged nobody while the board did. After a change to how a player
  is rated, re-run the panel, put what it prints into `calibration` in
  `team-strength-2026.json`, and rebaseline.
- **A change is reported with what it did not do.** The age line cut the
  player error from 1.773 to 1.714 and left the team error where the age
  multiplier alone had it (3.48). Both numbers are in the code beside it.

## Writing

Site copy and commit messages are plain statements: what happened, what the
agreement says with the article and section, what changed. No hedging, no
marketing voice. A citation is checked against the text (`CBA.pdf` at the repo
root, not committed) before it goes on a page.

## Tests

Tests are named for the claim they keep true and usually open with the real
case that prompted them. Data-dated assertions are normal here; when a refresh
makes one false, update it with the reason (see the Blake Wesley note in
`tradeEligibility.test.ts`). Prefer an assertion computed from `SIM_DATE` or
the calendar over one that names today's date.
