// The thirty teams as Spotrac addresses and names them.

/** Team code → the slug in a Spotrac team URL. */
export const SLUGS = {
  ATL: "atlanta-hawks", BOS: "boston-celtics", BKN: "brooklyn-nets", CHA: "charlotte-hornets",
  CHI: "chicago-bulls", CLE: "cleveland-cavaliers", DAL: "dallas-mavericks", DEN: "denver-nuggets",
  DET: "detroit-pistons", GSW: "golden-state-warriors", HOU: "houston-rockets", IND: "indiana-pacers",
  LAC: "la-clippers", LAL: "los-angeles-lakers", MEM: "memphis-grizzlies", MIA: "miami-heat",
  MIL: "milwaukee-bucks", MIN: "minnesota-timberwolves", NOP: "new-orleans-pelicans",
  NYK: "new-york-knicks", OKC: "oklahoma-city-thunder", ORL: "orlando-magic",
  PHI: "philadelphia-76ers", PHX: "phoenix-suns", POR: "portland-trail-blazers",
  SAC: "sacramento-kings", SAS: "san-antonio-spurs", TOR: "toronto-raptors", UTA: "utah-jazz",
  WAS: "washington-wizards",
};

export const TEAM_CODES = Object.keys(SLUGS);

/** Codes Spotrac has printed for a team that are not the ones used here. */
const CODE_FIX = { WSH: "WAS", GS: "GSW", NO: "NOP", NY: "NYK", SA: "SAS", PHO: "PHX", LA: "LAC", BRK: "BKN", CHO: "CHA" };

const slugOf = (name) => String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const BY_SLUG = Object.fromEntries(Object.entries(SLUGS).map(([code, slug]) => [slug, code]));
// "Los Angeles Clippers" is also how the Clippers are written.
BY_SLUG["los-angeles-clippers"] = "LAC";

/** "Denver Nuggets" → "DEN". Undefined for a name that is not a team's. */
export const teamByName = (name) => BY_SLUG[slugOf(name)];

/** "DEN" → "Denver Nuggets", as Basketball-Reference writes it. */
export const teamName = (code) =>
  code === "LAC" ? "Los Angeles Clippers" : SLUGS[code].split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

/** "DEN", "WSH" → the code used here. Undefined for a string that is not a team's code. */
export function teamByCode(code) {
  const c = CODE_FIX[code] ?? code;
  return c in SLUGS ? c : undefined;
}
