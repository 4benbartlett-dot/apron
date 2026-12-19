// The schedule page lists one game that is not in the standings: the NBA Cup
// championship. Every other Cup game is one of a team's 82. Basketball-
// Reference marks the whole tournament "NBA Cup" and the final no differently
// (Dec 11, 2026: San Antonio 84, Boston 94, the day both had an 83rd game), so
// the final is told by what it does to the count: it is the one Cup game that
// leaves both of its teams with 83.

const GAMES = 82;

/**
 * rows: [{ date, away, home, awayPts?, homePts?, remarks? }] as the page gives them.
 * Returns the games that count, the one dropped, and what does not add up.
 */
export function regularSeasonGames(rows) {
  const count = {};
  for (const g of rows) for (const t of [g.away, g.home]) count[t] = (count[t] ?? 0) + 1;
  const dropped = rows.filter(
    (g) => /NBA Cup/i.test(g.remarks ?? "") && count[g.away] === GAMES + 1 && count[g.home] === GAMES + 1,
  );
  const games = rows.filter((g) => !dropped.includes(g)).map(({ remarks, ...g }) => g);
  const problems = [];
  if (dropped.length > 1) problems.push(`${dropped.length} games look like the Cup final; there is one`);
  const left = {};
  for (const g of games) for (const t of [g.away, g.home]) left[t] = (left[t] ?? 0) + 1;
  for (const [t, n] of Object.entries(left)) if (n !== GAMES) problems.push(`${t} has ${n} games, not ${GAMES}`);
  return { games, dropped, problems };
}

/** Each team's record counted from the scores. */
export function recordsOf(games) {
  const rec = {};
  for (const g of games) {
    if (g.homePts == null || g.awayPts == null) continue;
    const [w, l] = g.homePts > g.awayPts ? [g.home, g.away] : [g.away, g.home];
    (rec[w] ??= { w: 0, l: 0 }).w++;
    (rec[l] ??= { w: 0, l: 0 }).l++;
  }
  return rec;
}
