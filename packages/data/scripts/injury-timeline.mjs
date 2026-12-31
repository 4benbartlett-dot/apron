// How long an injured player has left, from what is reported about him.
//
// The injury report is Basketball-Reference's, in sentences, so part of this
// reads English: injuryTimeline.test.ts in the web app holds it to sentences
// that have really been printed. The rest is what to do when the sentence
// gives no date, or gives one that has gone by with the player still out.
// Those numbers are measured, by calibrate-injuries.mjs, from what became of
// everyone this repo's own pulls have listed (injury-calibration.json).

export const DAY = 86400000;
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, several: 3, few: 3, couple: 2 };
const num = (w) => (/^\d+(\.\d+)?$/.test(w) ? Number(w) : WORDS[w.toLowerCase()]);
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Listed out, and not for the season. */
export const isOut = (desc) => /^out\b/i.test(desc) && !/^out for (the )?season/i.test(desc);

/**
 * How long he is out, in days from the report, from the report's OWN words:
 * "3-4 weeks", "6-8 weeks", "up to two months", "between January and
 * February", "several months", "out for season". Null when it gives none.
 *
 * "At least 2 more months" is a timeline too. Until Dec 23, 2026 the word in
 * the middle hid it: Leonard, two months away, was read as having none, given
 * a week, and then counted as healthy.
 */
export function statedDays(desc, reported) {
  const d = desc.toLowerCase();
  if (/out for (the )?season|remainder of the (20\d\d.20\d\d )?season|season-ending|out for the 20\d\d.20\d\d season/.test(d)) return Infinity;
  const unit = (u) => (/month/.test(u) ? 30.4 : /week/.test(u) ? 7 : 1);
  const NUMW = "(\\d+(?:\\.\\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|several|few|couple)";
  const MORE = "(?:(?:more|additional|full)\\s+)?";
  const range = d.match(new RegExp(`${NUMW}\\s*(?:-to-|-|–|to)\\s*${NUMW}\\s*${MORE}(day|week|month)s?`));
  // The UPPER end of a range, as the wire parser does (parseAbsence in league.ts):
  // teams sit players past the optimistic number.
  if (range) return num(range[2]) * unit(range[3]);
  const single = d.match(new RegExp(`${NUMW}(?:\\s+of)?\\s+${MORE}(day|week|month)s?`));
  if (single && num(single[1]) != null) return num(single[1]) * unit(single[2]);
  // "return sometime between January and February", "expected back in
  // December". The month he was hurt in is not one of them: "between December
  // and January after rupturing his tendon in March" put Moody back in late
  // January. "May" is a month only where a month goes.
  const ahead = d.replace(/\b(after|following|since)\b.*$/, "");
  const named = MONTHS.map((m, i) => ((m === "may" ? /\b(in|until|by|and|or|to|early|mid|late)[ -]may\b/ : new RegExp(`\\b${m}\\b`)).test(ahead) ? i : -1)).filter((i) => i >= 0);
  if (named.length && /return|back|sidelined|until|between|targeting|timeline/.test(ahead)) {
    const r = new Date(reported);
    // "Targeting mid-to-late January" (Edwards, Dec 24, 2026) is about the
    // 20th. A month with no such word is its middle.
    const PART = { early: 5, mid: 15, late: 25 };
    const dayIn = (mi) => {
      const m = ahead.match(new RegExp(`\\b(early|mid|late)(?:[ -](?:to|or)[ -](early|mid|late))?[ -]${MONTHS[mi]}\\b`));
      return m ? (PART[m[1]] + PART[m[2] ?? m[1]]) / 2 : 15;
    };
    const at = (mi) => {
      const y = r.getFullYear() + (mi < r.getMonth() ? 1 : 0);
      return new Date(y, mi, dayIn(mi)).getTime();
    };
    const mid = named.map(at).reduce((a, b) => a + b, 0) / named.length;
    return Math.max(0, (mid - r.getTime()) / DAY);
  }
  return null;
}

/**
 * The day the sentence was said. The report's date column is its last UPDATE,
 * and an old sentence is updated often: "announced on Monday (Aug. 24) that
 * Sharpe expected to miss 6 months" was dated Dec 11, so his six months began
 * again in December and he was out for the year. The sentence prints its own
 * day, and the clock runs from that.
 */
export function saidOn(desc, updated) {
  const m = desc.match(/\((Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.? (\d{1,2})\)/);
  if (!m) return updated;
  const month = MONTHS.findIndex((x) => x.startsWith(m[1].slice(0, 3).toLowerCase()));
  const day = new Date(updated.getFullYear(), month, Number(m[2]));
  if (day > updated) day.setFullYear(day.getFullYear() - 1);
  return updated - day > 300 * DAY ? updated : day;
}

/**
 * Months out for the injuries with a known recovery, when the report gives no
 * date. An Achilles or an ACL counts only when it is torn: Aaron Wiggins's
 * tendinitis ("Out (Achilles)", Dec 19, 2026, two weeks) was read as a torn
 * one and cost him the season. A labrum repair is the "at least 5 months" the
 * Suns' was given (Mark Williams, Sep 10, 2026).
 */
export function recoveryMonths(desc) {
  const d = desc.toLowerCase();
  const torn = /\btorn?\b|\btear|ruptur|repair|surg/.test(d);
  if (torn && d.includes("achilles")) return 12;
  if (torn && /\bacl\b/.test(d)) return 11;
  if (torn && d.includes("patellar") || d.includes("microfracture")) return 9;
  if (torn && d.includes("labrum")) return 5;
  if (d.includes("knee") && /(?<!arthroscopic[^.]*)surg|torn|repair/.test(d)) return 6;
  if (d.includes("fracture") || d.includes("broken") || d.includes("stress")) return 4.5;
  if (d.includes("hip") && d.includes("surg")) return 6;
  if (d.includes("foot") && d.includes("surg")) return 5;
  return 0; // minor, soft-tissue, or anything else
}

/** What the report calls the injury. "Torn" only when it says so. */
export function injuryType(desc) {
  const d = desc.toLowerCase();
  if (/\btorn?\b|\btear|ruptur/.test(d) || /^out for (the )?season/.test(d)) {
    if (d.includes("achilles")) return "Torn Achilles";
    if (/\bacl\b/.test(d)) return "Torn ACL";
  }
  const m = desc.match(/\(([^)]+)\)/); // the report puts the body part in parentheses
  return m ? m[1] : "Injury";
}

/** Days more, for a player out `sofar` days whose report gives no timeline. */
export const typicalMore = (cal, sofar) => cal.noTimeline.find((b) => sofar <= b.to).more;

/** A season's days to a game. */
export const DAYS_PER_GAME = 174 / 82;

/** Games more for a player out hurt, by how many he has missed, from what
 * happened to everyone last season (injury-absences.json). */
export const gamesMore = (absences, { missed, major }) =>
  missed <= 0 ? 1 : Math.max(1, absences[major ? "major" : "minor"].find((b) => missed <= b.to).more);

const dayOf = (s) => new Date(`${s}T00:00:00`);

/**
 * An estimate from daysLeft as games on his team's own schedule: how many of
 * `left` (the dates it has yet to play, in order) he misses, and the game he
 * is back for. Listed out is at least the next game.
 */
export function gamesOnSchedule(est, left, today, listedOut) {
  if (est.days === Infinity) return { games: left.length };
  const back = today.getTime() + est.days * DAY;
  const n = est.games ?? left.filter((d) => dayOf(d).getTime() < back).length;
  const games = Math.min(left.length, Math.max(listedOut ? 1 : 0, n));
  return games && games < left.length ? { games, back: left[games] } : { games };
}

/**
 * Days from `today` until he plays, and what that rests on.
 *
 *   filed     a reported return from injury-returns.json, if there is one
 *   until     the date an earlier report gave, when this one gives none: "OUT
 *             for Wednesday's game" does not take back "six weeks"
 *   since     the day he was first listed with this injury
 *   official  games missed and kind of injury, from the NBA's own report
 */
export function daysLeft({ desc, updated, since = updated, today, cal, filed, until, official, absences }) {
  const left = (end) => (end - today) / DAY;
  const said = saidOn(desc, updated);
  const stated = statedDays(desc, said);
  // A timeline printed after the return was filed is the newer word.
  if (filed && !(stated != null && said > filed.filed)) {
    // An operation with no date for a return: what a tear, a break or an
    // operation cost everyone who had one last season.
    if (filed.operation) {
      const games = gamesMore(absences, { missed: official?.missed ?? 1, major: true });
      return { days: games * DAYS_PER_GAME, games, basis: "reported" };
    }
    if (filed.back === Infinity) return { days: Infinity, basis: "reported" };
    const days = left(filed.back);
    if (days > 0) return { days, basis: "reported", until: filed.back };
    return { days: isOut(desc) ? cal.statedFloor : 2, basis: "date passed" };
  }
  if (stated === Infinity) return { days: Infinity, basis: "out for the season" };
  if (/^day to day/i.test(desc)) return { days: Math.max(0, left(new Date(updated.getTime() + 2 * DAY))), basis: "day to day" };
  if (stated != null) {
    const end = new Date(said.getTime() + stated * DAY);
    if (!isOut(desc)) return { days: Math.max(0, left(end)), basis: "stated timeline", until: end };
    // Close to the date or past it and still out, he is about this far away.
    return { days: Math.max(cal.statedFloor, left(end)), basis: left(end) > 0 ? "stated timeline" : "date passed", until: end };
  }
  if (until && left(until) > cal.statedFloor) return { days: left(until), basis: "earlier timeline", until };
  // No date, and the league's report has him down with something short of a
  // tear, a break or an operation: how many games he has missed says more than
  // the sentence does. Until Dec 30, 2026 "surgery" or "stress" anywhere in it
  // cost him months, and players who had not missed a game were 8 games wrong.
  if (official && absences && isOut(desc) && !official.major) {
    const games = gamesMore(absences, official);
    return { days: games * DAYS_PER_GAME, games, basis: "games missed so far" };
  }
  const months = recoveryMonths(desc);
  if (months > 0) {
    // A PARTIAL tear is not the rupture the window was set for: a quarter of it.
    const partial = /partial/i.test(desc);
    const end = new Date(since.getTime() + months * 30.4 * DAY * (partial ? 0.25 : 1));
    if (left(end) > 0) return { days: left(end), basis: partial ? "injury type (partial)" : "injury type", until: end };
  }
  if (isOut(desc)) return { days: typicalMore(cal, Math.round((today - since) / DAY)), basis: "no timeline" };
  return { days: 0, basis: "none" };
}
