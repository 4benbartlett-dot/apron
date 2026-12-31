import { ImageResponse } from "next/og";
import { summarizeTrade, filingNo, decodeTradeParam, verdictLine } from "@/lib/trade-share";
import { DAILY_DAYS, type DailyDay, type DailyPuzzle } from "@apron/data";
import { dayFor, leagueDay } from "@/lib/dailyShared";
import { DAILY_ON } from "@/lib/dailyOn";
import { pageCard, type PageCard } from "@/lib/pageCard";
import { C } from "@/lib/league";

const truncate = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
/** Verdict color that reads on the dark seal strip. */
const accent2 = (legal: boolean) => (legal ? "#7fb069" : "#e07a5f");
import type { ApronTier } from "@apron/cba-engine";

export const runtime = "nodejs";

// Paper cap-sheet identity (matches globals.css).
const bg = "#f4f1e9";
const panel = "#fdfcf8";
const border = "#ddd6c3";
const ink = "#211d13";
const muted = "#746c57";

const TIER: Record<ApronTier, { label: string; color: string }> = {
  below_cap: { label: "UNDER CAP", color: "#2b7a3f" },
  over_cap: { label: "OVER CAP", color: "#33619f" },
  taxpayer: { label: "LUXURY TAX", color: "#96690a" },
  first_apron: { label: "FIRST APRON", color: "#b65410" },
  second_apron: { label: "SECOND APRON", color: "#bd2828" },
};

const mono = "ui-monospace, Menlo, monospace";

const sienna = "#b4501e";
const panel2 = "#ece8db";
const accentInk = "#8a3a12";
const POS_C: Record<string, string> = {
  PG: "#2b7a3f",
  SG: "#33619f",
  SF: "#96690a",
  PF: "#b65410",
  C: "#bd2828",
};
const rgba = (hex: string, a: number) => {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};
const money = (n: number) => `${n < 0 ? "-" : ""}$${(Math.abs(n) / 1e6).toFixed(1)}M`;
// The exact modal logo mark, baked to concrete colors so it rasterizes.
const markSvg =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${ink}"/><line x1="11" y1="41" x2="53" y2="41" stroke="${sienna}" stroke-width="4.5" stroke-dasharray="7.5 6" stroke-linecap="round"/><path d="M13 54 C 20 25, 37 14, 50 22" fill="none" stroke="${bg}" stroke-width="5" stroke-linecap="round"/><circle cx="50.5" cy="21.5" r="6.5" fill="${bg}"/></svg>`,
  );

// ✓ / ✗ / ⇄ as SVG icons — Satori's default font has no such glyphs, so
// the raw characters would render as empty boxes.
const svgIcon = (inner: string) =>
  "data:image/svg+xml," +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${inner}</svg>`);
const checkImg = svgIcon(
  `<path d="M2.5 8.5 L6.4 12.4 L13.5 3.5" fill="none" stroke="#2b7a3f" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>`,
);
const crossImg = svgIcon(
  `<path d="M4 4 L12 12 M12 4 L4 12" fill="none" stroke="#bd2828" stroke-width="2.1" stroke-linecap="round"/>`,
);
const swapImg = svgIcon(
  `<path d="M2 5.2 L13 5.2 M10.3 2.6 L13 5.2 L10.3 7.8 M14 10.8 L3 10.8 M5.7 8.2 L3 10.8 L5.7 13.4" fill="none" stroke="${muted}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`,
);

// Compact display payload the client passes (?d=), so the download is a
// pixel copy of the on-screen modal AND uses the live-session numbers.
type PLine = [string, number | null, string | null]; // [label, salary|null(pick), pos|null]
interface PTeam {
  id: string;
  nm: string;
  tr: ApronTier;
  gt: number;
  st: number;
  g: PLine[];
  s: PLine[];
  /** Column labels — "GETS"/"SENDS" unless the card is for a signing or a
   * waive, where the same two columns read "SIGNS"/"VIA" or "WAIVES"/"DEAD". */
  gl?: string;
  sl?: string;
}
interface Payload {
  v: number;
  lg: number; // legal 1/0
  tm: PTeam[];
  ck: [number, string][]; // [ok, text]
  fx: string; // one route to legal
  fn: string; // filing "NO. 26-XXXXX"
  /** The card's sign-off when it is not the default ("Legal at the Feb. 11
   * trade deadline"). Absent on cards minted before the board had a day. */
  vl?: string;
  /** Client's "Filed" date — the server clock may sit past midnight UTC
   * while the user's card on screen still says yesterday. */
  dt?: string;
  /** Stamp text when the card is not a trade ("LEGAL SIGNING", "STRETCHED").
   * The verdict color still follows `lg`. */
  vt?: string;
  /** "trade" (default) | "sign" | "waive" — only changes the footer wording. */
  kd?: string;
}

// Natural (tight) height for the feed card, so it matches the modal's grow.
function feedHeight(p: Payload): number {
  // Estimated because Satori needs a fixed canvas; erring slightly generous so
  // the footer never clips, tuned so the common card sits close-to-tight.
  let h = 34 + 36 + 74 + 74 + 28 + 48 + 78 + 30; // padT+padB, masthead, logos row, checks label, seal, bar, margin
  for (const t of p.tm) h += 52 + Math.max(t.g.length, t.s.length, 1) * 40 + 34 + 14;
  // 80 characters a line, not 88: four long checks clipped the footer bar.
  for (const c of p.ck) h += 28 * Math.max(1, Math.ceil(c[1].length / 80)) + 14;
  if (p.fx) h += 28 * Math.max(1, Math.ceil(p.fx.length / 84)) + 42;
  return Math.round(h);
}

function DealLine({ l }: { l: PLine }) {
  const [label, amount, pos] = l;
  if (amount === null) {
    return (
      <div style={{ display: "flex", fontSize: 21, fontWeight: 600, color: accentInk, fontFamily: mono }}>
        {label}
      </div>
    );
  }
  const pc = pos ? POS_C[pos] ?? muted : muted;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        {pos ? (
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              minWidth: 28,
              marginRight: 9,
              padding: "3px 5px",
              borderRadius: 4,
              fontSize: 14,
              fontWeight: 700,
              color: pc,
              background: rgba(pc, 0.16),
              fontFamily: mono,
            }}
          >
            {pos}
          </div>
        ) : null}
        <div style={{ display: "flex", fontSize: 23, color: ink }}>{label}</div>
      </div>
      <div style={{ display: "flex", fontSize: 22, color: muted, fontFamily: mono }}>{money(amount)}</div>
    </div>
  );
}

function TeamCard({ t, origin }: { t: PTeam; origin: string }) {
  const tier = TIER[t.tr] ?? TIER.over_cap;
  const column = (dir: "g" | "s") => {
    const lines = dir === "g" ? t.g : t.s;
    return (
      <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "14px 22px" }}>
        <div style={{ display: "flex", fontSize: 14, fontWeight: 600, letterSpacing: 1, color: muted, marginBottom: 9 }}>
          {(() => {
            // A signing/waive card's second column holds the mechanism or the
            // player, not a dollar total — a custom label with $0 shows bare.
            const label = dir === "g" ? t.gl ?? "GETS" : t.sl ?? "SENDS";
            const amt = dir === "g" ? t.gt : t.st;
            const custom = dir === "g" ? t.gl : t.sl;
            return custom && amt === 0 ? label : `${label} · ${money(amt)}`;
          })()}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          {lines.length === 0 ? (
            <div style={{ display: "flex", fontSize: 22, color: muted }}>—</div>
          ) : (
            lines.map((l, i) => <DealLine key={i} l={l} />)
          )}
        </div>
      </div>
    );
  };
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        border: `1px solid ${border}`,
        borderRadius: 12,
        background: panel,
        marginBottom: 14,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 22px",
          borderBottom: `1px solid ${border}`,
          background: rgba(panel2, 0.55),
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${origin}/logos/${t.id}.png`} width={26} height={26} style={{ marginRight: 10 }} alt="" />
          <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: ink }}>{t.nm}</div>
        </div>
        <div
          style={{
            display: "flex",
            border: `1.5px solid ${tier.color}`,
            borderRadius: 5,
            padding: "3px 9px",
            fontSize: 15,
            fontWeight: 700,
            letterSpacing: 1,
            color: tier.color,
            background: rgba(tier.color, 0.12),
          }}
        >
          {tier.label}
        </div>
      </div>
      <div style={{ display: "flex" }}>
        {column("g")}
        <div style={{ display: "flex", width: 1, background: border }} />
        {column("s")}
      </div>
    </div>
  );
}

function RichTradeCard({ p, origin, date }: { p: Payload; origin: string; date: string }) {
  const legal = p.lg === 1;
  const vc = legal ? "#2b7a3f" : "#bd2828";
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: bg,
        fontFamily: "sans-serif",
        padding: "34px 36px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          paddingBottom: 16,
          borderBottom: `1px solid ${border}`,
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={markSvg} width={40} height={40} style={{ marginRight: 12, borderRadius: 9 }} alt="" />
          <div style={{ display: "flex", fontSize: 28, fontWeight: 700, color: ink }}>Over the Apron</div>
        </div>
        <div style={{ display: "flex", fontSize: 18, letterSpacing: 1, color: muted, fontFamily: mono }}>
          {`OVERTHEAPRON.COM · ${p.fn}`}
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "18px 0" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          {p.tm.map((t, i) => (
            <div key={t.id} style={{ display: "flex", alignItems: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {i > 0 ? <img src={swapImg} width={22} height={22} style={{ margin: "0 11px" }} alt="" /> : null}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${origin}/logos/${t.id}.png`} width={34} height={34} alt="" />
            </div>
          ))}
        </div>
        <div
          style={{
            display: "flex",
            border: `3px solid ${vc}`,
            borderRadius: 9,
            padding: "3px 16px",
            fontSize: 26,
            fontWeight: 800,
            letterSpacing: 2,
            color: vc,
            transform: "rotate(-3deg)",
          }}
        >
          {p.vt ?? (legal ? "LEGAL TRADE" : "BLOCKED")}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", marginTop: 2 }}>
        {p.tm.map((t) => (
          <TeamCard key={t.id} t={t} origin={origin} />
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column", marginTop: 6 }}>
        <div style={{ display: "flex", fontSize: 15, fontWeight: 600, letterSpacing: 1, color: muted, marginBottom: 11 }}>
          {legal ? "WHY IT WORKS" : "WHY IT DOESN'T"}
        </div>
        {p.ck.map((c, i) => (
          <div key={i} style={{ display: "flex", alignItems: "flex-start", marginBottom: 12 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={c[0] ? checkImg : crossImg} width={20} height={20} style={{ marginRight: 12, marginTop: 3 }} alt="" />
            <div style={{ display: "flex", fontSize: 21, lineHeight: 1.35, color: ink, flexShrink: 1 }}>{c[1]}</div>
          </div>
        ))}
        {p.fx ? (
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              marginTop: 6,
              paddingTop: 12,
              borderTop: `1px dashed ${border}`,
              fontSize: 19,
              lineHeight: 1.35,
              color: muted,
            }}
          >
            <div style={{ display: "flex", flexShrink: 0, fontWeight: 700, color: accentInk, marginRight: 7 }}>
              One route to legal:
            </div>
            <div style={{ display: "flex", flexGrow: 1, flexShrink: 1 }}>{p.fx}</div>
          </div>
        ) : null}
      </div>

      <div style={{ display: "flex", flexGrow: 1, minHeight: 12 }} />

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          paddingTop: 12,
          borderTop: `1px dashed ${border}`,
          fontSize: 15,
          letterSpacing: 1,
          color: muted,
          fontFamily: mono,
        }}
      >
        <div style={{ display: "flex" }}>{`FILED ${date.toUpperCase()} · ${p.fn}`}</div>
        <div style={{ display: "flex", fontWeight: 700, color: vc }}>
          {(p.vl ?? (legal ? "Legal under the 2023 CBA" : "Blocked under the 2023 CBA")).toUpperCase()}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "center",
          marginTop: 14,
          background: ink,
          borderRadius: 10,
          padding: "15px 0",
          fontSize: 18,
          fontWeight: 700,
          letterSpacing: 2,
          color: bg,
        }}
      >
        {p.kd && p.kd !== "trade" ? "FULL RULING AT OVERTHEAPRON.COM" : "FULL TRADE + RULING AT OVERTHEAPRON.COM"}
      </div>
    </div>
  );
}

function Wordmark() {
  return (
    <div style={{ display: "flex", alignItems: "center" }}>
      <div
        style={{
          width: 44,
          height: 44,
          background: ink,
          borderRadius: 10,
          position: "relative",
          display: "flex",
          marginRight: 14,
        }}
      >
        {/* the vault: dashed apron line, arc clearing it, ball at the apex */}
        <div
          style={{
            position: "absolute",
            left: 7,
            right: 7,
            top: 28,
            height: 4.5,
            background: `repeating-linear-gradient(90deg, ${sienna} 0px, ${sienna} 6px, transparent 6px, transparent 10px)`,
            borderRadius: 2,
            display: "flex",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 7,
            top: 12,
            width: 26,
            height: 30,
            border: "3.5px solid transparent",
            borderTopColor: bg,
            borderLeftColor: bg,
            borderRadius: "100%",
            transform: "rotate(32deg)",
            display: "flex",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 29,
            top: 9,
            width: 10,
            height: 10,
            borderRadius: 10,
            background: bg,
            display: "flex",
          }}
        />
      </div>
      <div style={{ fontSize: 32, fontWeight: 700, color: ink, letterSpacing: -0.5 }}>
        Over the Apron
      </div>
    </div>
  );
}

const DIMS = {
  feed: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
} as const;

/** The Daily's card: the day's first trade and the question, never an answer. */
function DailyCard({ day }: { day: DailyDay }) {
  const p: DailyPuzzle = day.puzzles[0]!;
  const side = (s: DailyPuzzle["sides"][number]) => (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, background: panel, border: `1px solid ${border}`, borderRadius: 14, overflow: "hidden" }}>
      <div style={{ display: "flex", padding: "14px 24px", background: panel2, borderBottom: `1px solid ${border}`, fontSize: 19, letterSpacing: 1.5, color: muted, fontFamily: mono }}>
        {`${s.teamName.toUpperCase()} SEND`}
      </div>
      <div style={{ display: "flex", flexDirection: "column", padding: "8px 24px 14px" }}>
        {s.sends.slice(0, 4).map((a) => (
          <div key={a.name} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "9px 0" }}>
            <div style={{ display: "flex", fontSize: s.sends.length > 2 ? 27 : 32, fontWeight: 700 }}>{truncate(a.name, 26)}</div>
            {a.salary != null && <div style={{ display: "flex", fontSize: 23, color: muted, fontFamily: mono, marginLeft: 16 }}>{money(a.salary)}</div>}
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: bg, color: ink, padding: "48px 56px", fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Wordmark />
        <div style={{ display: "flex", fontSize: 21, letterSpacing: 2, color: accentInk, fontFamily: mono, fontWeight: 600 }}>{`THE DAILY · NO. ${day.n}`}</div>
      </div>
      <div style={{ display: "flex", alignItems: "center", marginTop: 34 }}>
        {side(p.sides[0])}
        <div style={{ display: "flex", padding: "0 20px", fontSize: 19, letterSpacing: 2, color: muted, fontFamily: mono }}>FOR</div>
        {side(p.sides[1])}
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <div style={{ display: "flex", fontSize: 58, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1.05 }}>Is it legal?</div>
          <div style={{ display: "flex", marginLeft: 28 }}>
            {day.puzzles.map((x, i) => (
              <div key={x.token} style={{ display: "flex", width: 34, height: 34, borderRadius: 7, marginRight: 9, border: `2.5px solid ${i === 0 ? ink : border}`, background: i === 0 ? panel : "transparent" }} />
            ))}
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 25, color: muted, marginTop: 10 }}>{`Trade 1 of ${day.puzzles.length} today. If not, which rule stops it?`}</div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", borderTop: `1px solid ${border}`, paddingTop: 18, marginTop: 22, fontSize: 20, color: muted, fontFamily: mono }}>
        <div style={{ display: "flex" }}>FIVE REAL TRADES A DAY</div>
        <div style={{ display: "flex" }}>OVERTHEAPRON.COM/DAILY</div>
      </div>
    </div>
  );
}

/** The team's apron salary on one line with the four that matter. */
function PayrollBar({ payroll }: { payroll: number }) {
  const W = 1088;
  const lo = Math.min(C.salaryCap, payroll) - 12e6;
  const hi = Math.max(C.secondApron, payroll) + 12e6;
  const x = (n: number) => Math.round(((n - lo) / (hi - lo)) * W);
  const lines = [
    { at: C.salaryCap, name: "CAP", color: TIER.below_cap.color },
    { at: C.luxuryTaxLine, name: "TAX", color: TIER.taxpayer.color },
    { at: C.firstApron, name: "1ST APRON", color: TIER.first_apron.color },
    { at: C.secondApron, name: "2ND APRON", color: TIER.second_apron.color },
  ];
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: 128 }}>
      <div style={{ display: "flex", position: "absolute", left: 0, top: 46, width: W, height: 34, background: panel2, borderRadius: 6 }} />
      <div style={{ display: "flex", position: "absolute", left: 0, top: 46, width: x(payroll), height: 34, background: ink, borderRadius: 6 }} />
      {lines.map((l) => (
        <div key={l.name} style={{ display: "flex", position: "absolute", left: x(l.at) - 2, top: 34, width: 4, height: 58, background: l.color }} />
      ))}
      {lines.map((l, i) => (
        <div
          key={l.name}
          style={{ display: "flex", position: "absolute", left: Math.min(x(l.at) - 130, W - 260), width: 260, justifyContent: "center", top: i % 2 ? 2 : 100, fontSize: 20, fontFamily: mono, color: l.color, fontWeight: 600 }}
        >
          {`${l.name} ${money(l.at)}`}
        </div>
      ))}
    </div>
  );
}

/** An article's, a term's or a team page's card: what the page is called and
 * the line under it. */
function TitleCard({ card }: { card: PageCard }) {
  const n = card.title.length;
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: bg, color: ink, padding: "48px 56px", fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Wordmark />
        <div style={{ display: "flex", fontSize: 21, letterSpacing: 2, color: accentInk, fontFamily: mono, fontWeight: 600 }}>{card.kicker}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: "auto", marginBottom: "auto" }}>
        <div style={{ display: "flex", fontSize: n > 64 ? 62 : n > 40 ? 70 : 80, fontWeight: 700, letterSpacing: -2, lineHeight: 1.06 }}>{card.title}</div>
        <div style={{ display: "flex", fontSize: 30, color: muted, lineHeight: 1.35, marginTop: 24 }}>{truncate(card.line, 170)}</div>
        {card.payroll != null && (
          <div style={{ display: "flex", marginTop: 34 }}>
            <PayrollBar payroll={card.payroll} />
          </div>
        )}
      </div>
      <div
        style={{ display: "flex", width: 1088, height: 5, background: `repeating-linear-gradient(90deg, ${sienna} 0px, ${sienna} 22px, transparent 22px, transparent 38px)` }}
      />
      <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 18, fontSize: 20, color: muted, fontFamily: mono }}>
        <div style={{ display: "flex" }}>THE NBA SALARY CAP, SIMPLIFIED</div>
        <div style={{ display: "flex" }}>OVERTHEAPRON.COM</div>
      </div>
    </div>
  );
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  // A page's own card. One that doesn't exist gets the site's.
  const page = pageCard(url.searchParams.get("page") ?? "");
  if (page) return new ImageResponse(<TitleCard card={page} />, DIMS.feed);
  // The Daily: ?daily=YYYY-MM-DD draws that day's puzzle. A day that has not
  // come yet, or was never made, gets today's: the card must not show a
  // trade before its day.
  const dailyParam = url.searchParams.get("daily");
  if (dailyParam && DAILY_ON) {
    const today = leagueDay();
    const day = DAILY_DAYS.find((x) => x.date === dailyParam && x.date <= today) ?? dayFor(DAILY_DAYS, today);
    if (day?.puzzles.length) return new ImageResponse(<DailyCard day={day} />, DIMS.feed);
  }
  const t = url.searchParams.get("t") || "";
  const fmtParam = url.searchParams.get("fmt");
  const dims = DIMS[(fmtParam as keyof typeof DIMS) in DIMS ? (fmtParam as keyof typeof DIMS) : "feed"];

  // Rich, pixel-faithful card: the client passes what the modal computed
  // (?d=), so the download matches the on-screen card AND its live-session
  // numbers. Feed grows to fit; square/story are fixed frames.
  const dParam = url.searchParams.get("d");
  if (dParam) {
    try {
      const binary = atob(dParam.replace(/-/g, "+").replace(/_/g, "/"));
      const jsonStr = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
      const p = JSON.parse(jsonStr) as Payload;
      const date =
        p.dt || new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      const size =
        fmtParam === "square"
          ? { width: 1080, height: Math.max(1080, feedHeight(p)) }
          : fmtParam === "story"
            ? { width: 1080, height: Math.max(1920, feedHeight(p)) }
            : { width: 1080, height: feedHeight(p) };
      return new ImageResponse(<RichTradeCard p={p} origin={url.origin} date={date} />, size);
    } catch {
      /* malformed payload — fall through to the token recompute below */
    }
  }

  const s = summarizeTrade(t);
  // The day the link was judged on rides in the token; the card says which.
  const day = decodeTradeParam(t)?.day ?? "today";

  if (!s) {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            background: bg,
            color: ink,
            padding: 64,
            fontFamily: "sans-serif",
          }}
        >
          <Wordmark />
          <div style={{ display: "flex", flexDirection: "column", margin: "auto 0" }}>
            <div style={{ fontSize: 62, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1.1 }}>
              The NBA salary cap,
            </div>
            <div style={{ fontSize: 62, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1.1 }}>
              simplified.
            </div>
            <div style={{ fontSize: 26, color: muted, marginTop: 22, lineHeight: 1.4 }}>
              Trades, signings, aprons, hard caps, and playoff odds — with the rule shown when it matters.
            </div>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              borderTop: `1px solid ${border}`,
              paddingTop: 20,
              fontSize: 20,
              color: muted,
              fontFamily: mono,
            }}
          >
            <div>2026–27 · 2023 CBA</div>
            <div>OVERTHEAPRON.COM</div>
          </div>
        </div>
      ),
      dims,
    );
  }

  const accent = s.legal ? TIER.below_cap.color : TIER.second_apron.color;
  // 3-4 team deals need a denser card: the canvas is a fixed 1200×630, so
  // every extra team card is paid for with padding and type size, or the
  // last team's rows crash into the seal strip.
  const nTeams = Math.min(s.perTeam.length, 4);
  const compact = nTeams > 2;
  const dense = nTeams > 3;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: bg,
          color: ink,
          padding: dense ? 32 : compact ? 40 : 44,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Wordmark />
          {/* one string child on purpose: satori 500s on a non-flex div
              holding more than one child node (text + interpolation). */}
          <div style={{ fontSize: 20, color: muted, fontFamily: mono }}>
            {`OVERTHEAPRON.COM · ${filingNo(t)}`}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", marginTop: compact ? 10 : 12 }}>
          <div
            style={{
              display: "flex",
              border: `4px solid ${accent}`,
              borderRadius: 10,
              padding: "2px 18px",
              fontSize: compact ? 26 : 30,
              fontWeight: 800,
              color: accent,
              letterSpacing: 3,
              transform: "rotate(-3deg)",
            }}
          >
            {s.legal ? "LEGAL TRADE" : "BLOCKED"}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: compact ? 10 : 14 }}>
          {s.perTeam.slice(0, 4).map((pt, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                flexDirection: "column",
                background: panel,
                border: `1px solid ${border}`,
                borderRadius: 10,
                padding: dense ? "5px 16px" : compact ? "8px 20px" : "10px 22px",
                marginBottom: dense ? 5 : compact ? 8 : 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ fontSize: dense ? 19 : compact ? 22 : 27, fontWeight: 700 }}>{pt.name}</div>
                <div style={{ fontSize: dense ? 14 : 16, fontWeight: 700, color: TIER[pt.tier].color, letterSpacing: 1.2 }}>
                  {TIER[pt.tier].label}
                </div>
              </div>
              <div style={{ display: "flex", fontSize: dense ? 15 : compact ? 18 : 20, color: TIER.below_cap.color, marginTop: 4, fontFamily: mono }}>
                IN&nbsp;&nbsp;{truncate(pt.incoming.join(", ") || "—", 120)}
              </div>
              <div style={{ display: "flex", fontSize: dense ? 14 : compact ? 17 : 19, color: muted, marginTop: 2, fontFamily: mono }}>
                OUT&nbsp;{truncate(pt.outgoing.join(", ") || "—", 120)}
              </div>
              {/* Rule lines only on LEGAL cards — the share modal shows only
                  violations when blocked, and a green "legal under …" line
                  beside a BLOCKED stamp reads as a contradiction. */}
              {pt.rule && s.legal && !compact ? (
                <div style={{ display: "flex", alignItems: "center", fontSize: 15, color: muted, marginTop: 6 }}>
                  <div style={{ display: "flex", width: 7, height: 7, borderRadius: 7, background: TIER.below_cap.color, marginRight: 8 }} />
                  legal under {pt.rule}
                </div>
              ) : null}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
          <div
            style={{
              display: "flex",
              borderTop: `1px solid ${border}`,
              paddingTop: compact ? 10 : 12,
              fontSize: compact ? 16 : 18,
              color: muted,
            }}
          >
            {s.legal
              ? `${day === "deadline" ? "Judged on deadline day: clears" : "Clears"} salary matching, the aprons, and every hard cap${s.hasPicks ? " — Stepien rule included" : ""} on current rosters.`
              : truncate(s.reason || "Violates the 2023 CBA.", compact ? 150 : 210)}
          </div>
          {/* The growth loop lives HERE — this image is what X actually shows. */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginTop: compact ? 10 : 12,
              background: ink,
              color: bg,
              borderRadius: 10,
              padding: compact ? "10px 20px" : "12px 24px",
              fontSize: compact ? 18 : 21,
              fontWeight: 700,
              letterSpacing: 1.5,
            }}
          >
            <div style={{ display: "flex", color: accent2(s.legal) }}>
              {verdictLine(s.legal, day).toUpperCase()}
            </div>
            <div style={{ display: "flex" }}>{day === "deadline" ? "OVERTHEAPRON.COM" : "FULL RULING AT OVERTHEAPRON.COM"}</div>
          </div>
        </div>
      </div>
    ),
    dims,
  );
}
