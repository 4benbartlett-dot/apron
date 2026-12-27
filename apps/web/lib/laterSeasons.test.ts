import { describe, it, expect } from "vitest";
import { EXPERIENCE, FA_OVERRIDES, SIGNINGS } from "@apron/data";
import playerHistory from "../../../packages/data/src/player-stats-history.json";
import { BASE_CONTRACTS, C, UNSETTLED_SEASONS, YEAR, applyMove, experienceOf, normName, scaleMinimum, secondRoundExceptionYears, type Move } from "@/lib/league";

// Until Dec 26, 2026 a deal's third season on was often an assumption. Bam
// Adebayo's 2028-29 stood at $58,104,636, a raise the agreement does not allow;
// Jalen Duren's was $634,798 light; every second-round-exception contract had
// 5% raises where the exception sets each season by the minimum scale.

const active = new Map(BASE_CONTRACTS.filter((c) => !c.deadMoney).map((c) => [normName(c.playerName), c]));
const pay = (name: string, from = "2028-29") => {
  const c = active.get(normName(name));
  if (!c) throw new Error(`${name} is not on the sheet`);
  return c.years.filter((y) => y.leagueYear >= from).map((y) => y.salary);
};
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** This summer's signings whose every season is on the sheet. */
const signed = Object.values(SIGNINGS).flatMap((s) => {
  const c = active.get(normName(s.name));
  const years = c?.years.filter((y) => y.leagueYear >= YEAR) ?? [];
  return c && s.years > 1 && years.length === s.years ? [{ name: c.playerName, total: s.total, years, yos: experienceOf(c.playerId) }] : [];
});
const atScale = (d: (typeof signed)[number], k: number) => Math.abs(d.years[k]!.salary - scaleMinimum(d.yos, k)) <= 1;

const FOURTH_2025: Record<string, number> = {
  "Cooper Flagg": 19_178_145, "Dylan Harper": 17_172_993, "VJ Edgecombe": 15_445_878, "Kon Knueppel": 13_937_213, "Ace Bailey": 12_640_302,
  "Tre Johnson": 11_490_210, "Jeremiah Fears": 10_505_389, "Egor Dёmin": 9_639_521, "Collin Murray-Boyles": 8_874_684, "Khaman Maluach": 8_436_879,
  "Cedric Coward": 8_342_743, "Noa Essengue": 8_230_463, "Derik Queen": 8_107_917, "Carter Bryant": 7_983_538, "Thomas Sorber": 7_849_573,
  "Yang Hansen": 7_462_787, "Joan Beringer": 7_098_163, "Nolan Traoré": 6_457_282, "Kasparas Jakučionis": 6_205_686, "Will Riley": 6_155_352,
  "Drake Powell": 6_101_831, "Asa Newell": 6_042_813, "Nique Clifford": 5_979_481, "Jase Richardson": 5_910_882, "Ben Saraf": 5_720_775,
  "Danny Wolf": 5_559_639, "Hugo González": 5_528_065, "Liam McNeeley": 5_487_778, "Yanic Konan Niederhäuser": 5_448_356,
};
const FOURTH_2026: Record<string, number> = {
  "AJ Dybantsa": 20_457_253, "Darryn Peterson": 18_318_334, "Cameron Boozer": 16_476_088, "Caleb Wilson": 14_866_685, "Keaton Wagler": 13_483_363,
  "Mikel Brown Jr.": 12_256_488, "Darius Acuff Jr.": 11_205_972, "Kingston Flemings": 10_282_441, "Morez Johnson Jr.": 9_466_635,
  "Brayden Burries": 8_999_613, "Yaxel Lendeborg": 8_899_127, "Aday Mara": 8_779_458, "Nate Ament": 8_648_594, "Hannes Steinbach": 8_515_987,
  "Dailyn Swain": 8_373_123, "Bennett Stirtz": 7_960_540, "Ebuka Okorie": 7_571_497, "Christian Anderson Jr.": 7_202_639, "Allen Graves": 6_887_866,
  "Jayden Quaintance": 6_619_621, "Karim López": 6_565_964, "Labaron Philon Jr.": 6_508_870, "Zuby Ejiofor": 6_445_817, "Cameron Carr": 6_378_253,
  "Sergio de Larrea": 6_305_085, "Tarris Reed Jr.": 6_102_217, "Chris Cenac Jr.": 5_930_470, "Joshua Jefferson": 5_896_718,
  "Alex Karaban": 5_853_832, "Koa Peat": 5_811_811,
};

describe("the seasons after next", () => {
  it("a deal's seasons add up to its reported total", () => {
    expect(signed.length).toBeGreaterThan(40);
    const off = signed.filter((d) => Math.abs(sum(d.years.map((y) => y.salary)) - d.total) > 25).map((d) => d.name).sort();
    expect(off).toEqual([
      // Signed for $180,000,000. Spotrac's signing page still has the maximum.
      "Austin Reaves",
      // Spotrac's fourth season is $3,019,000, and with it the total is $474
      // less. The minimum for that season is $3,019,474.
      "Mohamed Diawara",
    ]);
    expect(sum(pay("Austin Reaves", YEAR))).toBe(180_000_000);
  });

  it("no deal is left without something that settles them", () => {
    expect(UNSETTLED_SEASONS).toEqual([]);
  });

  it("no raise or cut is more than 8% of the first season, except up to the minimum", () => {
    // Art. VII §5.
    const over = signed.flatMap((d) =>
      d.years.slice(1).flatMap((y, i) =>
        Math.abs(y.salary - d.years[i]!.salary) > 0.08 * d.years[0]!.salary + 2 && !atScale(d, i + 1) ? [`${d.name} ${y.leagueYear}`] : [],
      ),
    );
    expect(over).toEqual([]);
  });

  it("nobody is paid less than the minimum for the service he will have", () => {
    const under = signed.flatMap((d) => d.years.slice(0, 4).flatMap((y, k) => (k > 0 && y.salary < scaleMinimum(d.yos, k) - 1 ? [`${d.name} ${y.leagueYear}`] : [])));
    expect(under).toEqual([]);
  });

  it("a second-round-exception contract is the minimum scale, season by season", () => {
    // Art. VII §6(k)(2)-(3): "the player's applicable Minimum Player Salary".
    for (const n of ["Bogoljub Marković", "Khalifa Diop", "Bruce Thornton", "Isaiah Evans", "Meleek Thomas", "Trevon Brazile", "Jaden Bradley", "Henri Veesaar"])
      expect(pay(n, YEAR), n).toEqual([1_357_763, 2_294_370, 2_694_363, 2_918_152]);
    for (const n of ["Ryan Conwell", "Emanuel Sharp"]) expect(pay(n, YEAR), n).toEqual([1_357_763, 2_294_370, 2_694_363]);
    // The first season can be more than the minimum. His is $1,705,630.
    expect(pay("Baba Miller", YEAR)).toEqual([1_705_630, 2_294_370, 2_694_363, 2_918_152]);
    // What a bigger total leaves over goes on the first season, then the second.
    expect(secondRoundExceptionYears(9_612_515, 4).map((y) => y.salary)).toEqual([1_705_630, 2_294_370, 2_694_363, 2_918_152]);
    const most = secondRoundExceptionYears(20_000_000, 4).map((y) => y.salary);
    expect(most).toEqual([C.minimumSalaries[2], scaleMinimum(2, 1), 2_694_363, 2_918_152]);
  });

  it("the scale's first column is this season's minimum", () => {
    for (let yos = 0; yos <= 10; yos++) expect(scaleMinimum(yos, 0), `${yos} years`).toBe(C.minimumSalaries[yos]);
    expect(scaleMinimum(17, 2)).toBe(4_264_183);
  });

  it("a minimum contract signed on the board has the scale's second season", () => {
    // It had a 5% raise: $2,294,372 where the scale has $2,571,895.
    const id = "flaggco01";
    const sign: Move = { kind: "sign", label: "Sign", playerId: id, playerName: "One Year", teamId: "UTA", salary: C.minimumSalaries[1]!, years: 2, mechanism: "minimum" };
    const c = applyMove(BASE_CONTRACTS.filter((x) => x.playerId !== id), sign).find((x) => x.playerId === id)!;
    expect(c.years.find((y) => y.leagueYear === "2027-28")?.salary).toBe(2_571_895);
  });

  it("a maximum contract's raises are 8% of its first season", () => {
    for (const n of ["Bam Adebayo", "Luka Dončić", "Joel Embiid", "De'Aaron Fox"]) {
      const c = active.get(normName(n))!;
      const ys = c.years.filter((y) => y.leagueYear >= YEAR).map((y) => y.salary);
      for (let i = 1; i < ys.length - 1; i++) expect(Math.abs(ys[i + 1]! - ys[i]! - (ys[i]! - ys[i - 1]!)), `${n}, season ${i + 2}`).toBeLessThanOrEqual(2);
    }
    expect(pay("Bam Adebayo")).toEqual([57_406_428]);
    expect(pay("Joel Embiid")).toEqual([67_263_472]);
    expect(pay("De'Aaron Fox")).toEqual([57_406_428, 61_365_492]);
    for (const n of ["Paolo Banchero", "Chet Holmgren", "Jalen Williams"]) expect(pay(n), n).toEqual([47_838_690, 51_137_910, 54_437_130]);
  });

  it("a season on the sheet does not move because another was rounded", () => {
    // The feed had Walsh's option as "$2.41 million"; it is $2,406,205.
    expect(pay("Jordan Walsh")).toEqual([5_250_000, 5_500_000]);
    expect(pay("Devin Vassell")).toEqual([27_500_000]);
    expect(pay("Aaron Wiggins")).toEqual([8_168_226]);
  });

  it("a deal with the same raise every season keeps it, and one without is filed", () => {
    expect(pay("Peyton Watson")).toEqual([22_511_628, 23_534_884]);
    expect(pay("Tari Eason")).toEqual([16_301_892, 17_426_160, 18_550_428]);
    // 5% raises, then the minimum for a fifth-year player.
    expect(pay("Ron Harper Jr.")).toEqual([3_465_828, 3_779_359]);
    expect(pay("Kobe Sanders")).toEqual([2_884_353, 3_019_474]);
    // One season left is what the total has left.
    expect(pay("Kevin Huerter")).toEqual([8_746_479]);
    for (const [k, o] of Object.entries(FA_OVERRIDES)) {
      if (!o.seasons) continue;
      const c = active.get(k)!;
      for (const [y, salary] of Object.entries(o.seasons)) expect(c.years.find((x) => x.leagueYear === y)?.salary, `${k} ${y}`).toBe(salary);
    }
  });

  it("extensions written by hand come to what was reported", () => {
    expect(sum(pay("Saddiq Bey", "2027-28"))).toBe(55_500_000);
    expect(sum(pay("Brandin Podziemski", "2027-28"))).toBe(110_000_000);
    expect(sum(pay("Jamal Shead", "2027-28"))).toBe(24_000_000);
    // 140% of the $15,163,000 estimated average salary, then 8%.
    expect(pay("Payton Pritchard")).toEqual([Math.round(1.4 * C.estimatedAverageSalary), 22_926_456]);
    expect(pay("Dylan Cardwell")).toEqual([2_735_698]);
  });

  it("the fourth season of a rookie scale contract is the published one", () => {
    // Hoops Rumors, "Rookie Scale Salaries For 2025 (2026) NBA First-Round
    // Picks". Walter Clayton Jr. (18th in 2025) has been let go.
    const fourth: [string, Record<string, number>][] = [
      ["2028-29", FOURTH_2025],
      ["2029-30", FOURTH_2026],
    ];
    for (const [y, list] of fourth)
      for (const [name, salary] of Object.entries(list)) expect(active.get(normName(name))?.years.find((x) => x.leagueYear === y)?.salary, name).toBe(salary);
  });
});

describe("years of service", () => {
  it("a player whose first season was the last one has one", () => {
    const seasons = Object.entries((playerHistory as { bySeason: Record<string, { stats: Record<string, unknown> }> }).bySeason).sort(([a], [b]) => a.localeCompare(b));
    const first = new Map<string, string>();
    for (const [y, s] of seasons) for (const id of Object.keys(s.stats)) if (!first.has(id)) first.set(id, y);
    const more = Object.entries(EXPERIENCE).filter(([id, yos]) => first.get(id) === "2026" && yos !== 1).map(([id]) => id).sort();
    // On a roster in 2024-25 without playing, which counts (Art. I §1(iiii)):
    // DaRon Holmes II and Nikola Topić hurt all season, Ethan Thompson on an
    // Orlando two-way.
    expect(more).toEqual(["holmeda01", "thompet01", "topicni01"]);
    expect(EXPERIENCE.flaggco01).toBe(1);
  });
});
