// The NBA's own injury report: who is out of each game, and with what.
//
// It is a PDF table (Game Date, Matchup, Team, Player Name, Current Status,
// Reason) whose cells are centred, so a reason on two lines sits above and
// below its player's row. Words are read with their positions (`pdftotext
// -bbox`) and put in the column whose heading they start under. A reason goes
// to the nearest row; a team, matchup or date holds until the next one.

const TEAM = {
  Hawks: "ATL", Celtics: "BOS", Nets: "BKN", Hornets: "CHA", Bulls: "CHI", Cavaliers: "CLE", Mavericks: "DAL", Nuggets: "DEN", Pistons: "DET", Warriors: "GSW",
  Rockets: "HOU", Pacers: "IND", Clippers: "LAC", Lakers: "LAL", Grizzlies: "MEM", Heat: "MIA", Bucks: "MIL", Timberwolves: "MIN", Pelicans: "NOP", Knicks: "NYK",
  Thunder: "OKC", Magic: "ORL", "76ers": "PHI", Suns: "PHX", Blazers: "POR", Kings: "SAC", Spurs: "SAS", Raptors: "TOR", Jazz: "UTA", Wizards: "WAS",
};
const STATUS = new Set(["Out", "Doubtful", "Questionable", "Probable", "Available"]);
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");

/** html: `pdftotext -bbox`. Returns every row, every game, and who hasn't filed. */
export function parseInjuryReport(html) {
  const rows = [], games = [], unfiled = [];
  let cols = null, date = null, match = null, team = null;
  for (const page of html.split(/<page /).slice(1)) {
    const height = Number(page.match(/height="([\d.]+)"/)?.[1] ?? 0);
    const words = [...page.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map((m) => ({ x: +m[1], y: (+m[2] + +m[3]) / 2, t: decode(m[4]) }));
    const at = (t) => words.find((w) => w.t === t)?.x;
    if (at("Matchup") != null && at("Reason") != null)
      cols = [["match", at("Matchup")], ["team", at("Team")], ["player", at("Player")], ["status", at("Current")], ["reason", at("Reason")]];
    if (!cols) continue;
    const cells = { date: [], match: [], team: [], player: [], status: [], reason: [] };
    for (const w of words) {
      if (w.y < 20 || w.y > height - 30) continue;
      cells[cols.findLast(([, x]) => w.x >= x - 3)?.[0] ?? "date"].push(w);
    }
    const lines = (c) => {
      const out = [];
      for (const w of cells[c].sort((a, b) => a.y - b.y)) {
        const l = out.at(-1);
        if (l && Math.abs(l.y - w.y) < 2.5) l.words.push(w);
        else out.push({ y: w.y, words: [w] });
      }
      return out.map((l) => ({ y: l.y, t: l.words.sort((a, b) => a.x - b.x).map((w) => w.t).join(" ") }));
    };
    const st = lines("status").filter((l) => STATUS.has(l.t)).map((l) => ({ ...l, reason: [] }));
    const events = [];
    for (const l of lines("reason")) {
      if (/NOT YET SUBMITTED/.test(l.t)) { events.push({ y: l.y, o: 3, unfiled: true }); continue; }
      if (l.t === "Reason" || !st.length) continue;
      st.reduce((a, b) => (Math.abs(b.y - l.y) < Math.abs(a.y - l.y) ? b : a)).reason.push(l.t);
    }
    const names = lines("player");
    for (const l of lines("date")) { const m = l.t.match(/(\d\d)\/(\d\d)\/(\d{4})/); if (m) events.push({ y: l.y, o: 0, date: `${m[3]}-${m[1]}-${m[2]}` }); }
    for (const l of lines("match")) { const m = l.t.match(/([A-Z]{3})@([A-Z]{3})/); if (m) events.push({ y: l.y, o: 1, match: m[0] }); }
    // Only a team's own name: the page's title and number are in this column too.
    for (const l of lines("team")) { const k = Object.keys(TEAM).find((n) => l.t.includes(n)); if (k) events.push({ y: l.y, o: 2, team: TEAM[k] }); }
    for (const s of st) {
      const name = names.filter((l) => Math.abs(l.y - s.y) < 9 && (Math.abs(l.y - s.y) < 2.5 || !st.some((z) => Math.abs(z.y - l.y) < 2.5))).map((l) => l.t).join(" ");
      events.push({ y: s.y, o: 3, row: { name, status: s.t, reason: s.reason.join(" ") } });
    }
    for (const e of events.sort((a, b) => Math.round(a.y / 2.5) - Math.round(b.y / 2.5) || a.o - b.o)) {
      if (e.date) date = e.date;
      else if (e.match) { match = e.match; games.push({ date, away: match.slice(0, 3), home: match.slice(4) }); }
      else if (e.team) team = e.team;
      else if (e.unfiled) unfiled.push({ date, team });
      else rows.push({ date, team, ...e.row });
    }
  }
  const odd = rows.filter((r) => !r.date || !r.team || !r.name.includes(","));
  if (!rows.length || odd.length) throw new Error(`the injury report did not read: ${rows.length} rows, ${odd.length} of them without a date, a team or a "Last, First" name`);
  return { rows, games, unfiled };
}

const plain = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "").replace(/[^a-z]/g, "");
/** One spelling for a name, from "Last, First" or "First Last". */
export const nameKey = (n) => { const [last, first] = n.split(","); return plain(first ? `${first} ${last}` : n); };

/** Out hurt or ill, rather than resting, suspended or in the G League. A page
 * break can leave the end of the row above in front of the words. */
export const isInjury = (reason) => /Injury\/Illness|Reconditioning|Concussion/.test(reason);
export const injuryIn = (reason) => reason.replace(/^.*Injury\/Illness ?- ?/, "").trim();
/** A tear, a break, or an operation. */
export const isMajor = (reason) =>
  /surg|repair|\bacl\b|ruptur|\btorn\b|\btear\b|fractur|stress|lisfranc|thrombo|arthroscop|avulsion|disloc|sublux/i.test(injuryIn(reason));

/**
 * Each player's games in order, `out` where he missed it hurt, from reports
 * read one a day. A game his team never filed for is left out. Questionable
 * between two games missed is a game missed, and so is a day with no row
 * between two games missed with the same kind of injury.
 */
export function absences(reports) {
  const teamGames = {}, byPlayer = {}, silent = new Set();
  for (const { day, rows, games } of reports) {
    const filed = new Set(rows.filter((r) => r.date === day).map((r) => r.team));
    for (const g of games) if (g.date === day) for (const t of [g.away, g.home]) { (teamGames[t] ??= new Set()).add(day); if (!filed.has(t)) silent.add(`${day}${t}`); }
    for (const r of rows) if (r.date === day) ((byPlayer[nameKey(r.name)] ??= { name: r.name, on: {} }).on[day] = r);
  }
  const out = {};
  for (const [k, p] of Object.entries(byPlayer)) {
    const spans = [];
    for (const d of Object.keys(p.on).sort()) if (spans.at(-1)?.team !== p.on[d].team) spans.push({ team: p.on[d].team, from: d });
    const list = spans.flatMap((s, i) => [...(teamGames[s.team] ?? [])].sort()
      .filter((d) => d >= s.from && d < (spans[i + 1]?.from ?? "9999") && (p.on[d] || !silent.has(`${d}${s.team}`)))
      .map((day) => { const r = p.on[day]; return { day, team: s.team, status: r?.status ?? null, reason: r?.reason ?? "", out: !!r && /Out|Doubtful/.test(r.status) && isInjury(r.reason) }; }));
    list.forEach((g, i) => {
      const a = list[i - 1], b = list[i + 1];
      if (!g.out && a?.out && b?.out && (g.status === "Questionable" || (!g.status && isMajor(a.reason) === isMajor(b.reason)))) { g.out = true; g.reason ||= a.reason; }
    });
    out[k] = { name: p.name, games: list };
  }
  return out;
}
