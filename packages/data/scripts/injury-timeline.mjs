// How long an injury report says a player will be out. The reports are
// Basketball-Reference's, in sentences, so this reads English:
// injuryTimeline.test.ts in the web app holds it to sentences that have
// really been printed.

const DAY = 86400000;
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, several: 3, few: 2, couple: 2 };
const num = (w) => (/^\d+(\.\d+)?$/.test(w) ? Number(w) : WORDS[w.toLowerCase()]);
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/**
 * How long he is out, in days from the report, from the report's OWN words
 * where it gives a timeline — "3-4 weeks", "6-8 weeks", "up to two months",
 * "between January and February", "several months", "out for season" — and
 * from the injury type only where it gives none. In-season, the type windows
 * read a two-month arthroscopy (Edwards, Oct 27) as a lost season; the
 * report said two months.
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
  const range = d.match(new RegExp(`${NUMW}\\s*(?:-|–|to)\\s*${NUMW}\\s*${MORE}(day|week|month)s?`));
  // The UPPER end of a range, as the wire parser does (parseAbsence in league.ts):
  // teams sit players past the optimistic number.
  if (range) return num(range[2]) * unit(range[3]);
  const single = d.match(new RegExp(`${NUMW}(?:\\s+of)?\\s+${MORE}(day|week|month)s?`));
  if (single && num(single[1]) != null) return num(single[1]) * unit(single[2]);
  // "return sometime between January and February", "expected back in December"
  const named = MONTHS.map((m, i) => (d.includes(m) ? i : -1)).filter((i) => i >= 0);
  if (named.length && /return|back|sidelined|until|between|targeting|timeline/.test(d)) {
    const r = new Date(reported);
    const at = (mi) => {
      const y = r.getFullYear() + (mi < r.getMonth() ? 1 : 0);
      return new Date(y, mi, 15).getTime();
    };
    const mid = named.map(at).reduce((a, b) => a + b, 0) / named.length;
    return Math.max(0, (mid - r.getTime()) / DAY);
  }
  return null;
}
