"use client";

import { useEffect } from "react";
import { CALENDAR_2026_27 as CAL, regularSeasonDays, shortDate } from "@apron/cba-engine";

/** A paper-slip toast from the league office. The "heat" tone burns in the
 * site accent with a guttering stamp — reserved for Miami. */
export function leagueToast(stamp: string, text: string, tone: "green" | "red" | "heat" = "green", why?: string) {
  if (typeof document === "undefined") return;
  document.querySelector(".egg-toast")?.remove();
  const el = document.createElement("div");
  el.className = (tone === "heat" ? "egg-toast egg-heat" : "egg-toast") + (why ? " egg-receipt" : "");
  // League-office slips announce themselves to assistive tech too.
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  const color =
    tone === "green" ? "var(--tier-below_cap)" : tone === "heat" ? "var(--accent)" : "var(--tier-second_apron)";
  const safe = (t: string) => t.replace(/[<>&]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[ch]!);
  // A slip with a "why" footnote is an easter-egg receipt: it names the
  // trigger in small print and outlives the animation so it can be read.
  el.innerHTML = `<span class="stamp" style="color:${color}">${safe(stamp)}</span><span>${safe(text)}${why ? `<i class="toast-why">${safe(why)}</i>` : ""}</span>`;
  document.body.appendChild(el);
  // Slips linger long enough to actually READ — ~5.6s, or ~11s for receipts.
  setTimeout(() => el.remove(), why ? 11_600 : 5700);
}

/** Type a name, get a reply — anywhere, including search boxes. Matched
 * against the tail of the letters typed since the last non-letter key —
 * none of these words occur as the tail of real typing, so no false fires. */
type Slip = [string, string, "green" | "red"];
const WORD_EGGS: Record<string, Slip | (() => Slip)> = {
  stepien: ["Denied", "The league office would like a word before you finish that thought, Ted.", "red"],
  woj: ["Filed", "He would have reported it before you finished typing.", "green"],
  shams: ["Filed", "He had the terms before you hit the S.", "green"],
  tank: ["Noticed", "The floor is 90% of the cap. The league office sees you.", "red"],
  godmode: ["Denied", "There is no god mode here. There is only the collective bargaining agreement.", "red"],
  cba: ["Filed", "You're in the right place.", "green"],
  // The Sept. 2, 2026 ruling on the Clippers, and the man it was about.
  aspiration: ["Denied", "A no-show job. The league showed up: five firsts and $30 million.", "red"],
  ballmer: ["Suspended", "One year from all league and team activities. Close this tab, Steve.", "red"],
  boardman: ["Filed", "Board man gets paid. $700,000 of it went back.", "green"],
  funguy: ["Filed", "Ah. Ha. Ha. Ha.", "green"],
  tampering: ["Noticed", "The league office has asked for your phone records.", "red"],
  // The one that answers a question: how long until the deadline.
  deadline: () => {
    const day = md(CAL.tradeDeadline);
    const left = daysUntil(CAL.tradeDeadline);
    if (left > 1) return ["Filed", `${left} days to the trade deadline: ${day}, 3 p.m. Eastern.`, "green"];
    if (left === 1) return ["Filed", `The trade deadline is tomorrow: ${day}, 3 p.m. Eastern.`, "green"];
    if (left === 0) return ["Noticed", "The trade deadline is today, 3 p.m. Eastern. Why are you typing?", "red"];
    return ["Filed", `The trade deadline was ${day}. It is the buyout market now.`, "green"];
  },
};

/** "2027-02-11" → "Feb. 11". */
const md = (iso: string) => shortDate(iso).replace(/, \d{4}$/, "");
/** The league's day for the reader: the calendar date in New York, now. */
function leagueToday(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
const daysUntil = (iso: string) =>
  Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${leagueToday()}T00:00:00Z`)) / 86_400_000);

/** The days the league year turns on. A reader who shows up on one of them
 * gets a slip saying what changed that morning, once. The dates are the
 * engine calendar's; the sentences follow the /deadlines page. */
const DAY_SLIPS: { date: string; stamp?: string; text: string }[] = [
  { date: CAL.openingNight, stamp: "Opening night", text: `Salaries start counting by the day: ${regularSeasonDays(CAL)} of them.` },
  { date: CAL.dec15, text: "Most of this summer's free-agent signings can be traded from today." },
  { date: CAL.guaranteeDate, text: "A player still on a roster tonight is paid for the whole season." },
  { date: CAL.jan15, text: "The Bird re-signs who got a raise of more than 20% can be traded from today." },
  { date: CAL.tradeDeadline, stamp: "Deadline day", text: "Trades stop at 3 p.m. Eastern." },
  { date: CAL.playoffWaiverDeadline, text: "Waived by tonight, eligible for the playoffs somewhere else." },
  { date: CAL.regularSeasonEnd, stamp: "Game 82", text: "The regular season ends tonight. The cap year runs to June 30." },
];

/** Once a day per key, remembered in this browser. */
function firstToday(key: string): boolean {
  const k = `apron_egg_day:${key}`;
  const today = leagueToday();
  try {
    if (localStorage.getItem(k) === today) return false;
    localStorage.setItem(k, today);
  } catch {
    /* private mode: show it */
  }
  return true;
}

/** Dec. 25. Snow falls through the page for a few seconds, then a slip. The
 * holiday is the reader's own date, not the league's. */
export function snowfall() {
  const stamp = "Dec. 25";
  const text = "The league office is closed today. The board is open.";
  if (typeof document === "undefined") return;
  const still = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || document.querySelector(".egg-snow")) {
    leagueToast(stamp, text);
    return;
  }
  const wrap = document.createElement("div");
  wrap.className = "egg-snow";
  wrap.setAttribute("aria-hidden", "true");
  // Placed by arithmetic, not chance: the same snowfall for everyone, and no
  // two flakes share a column or a clock.
  let flakes = "";
  for (let i = 0; i < 42; i++) {
    const x = (i * 61.8) % 100;
    const size = 3 + ((i * 7) % 5);
    const dur = 5200 + ((i * 370) % 3600);
    const delay = (i * 173) % 4200;
    const drift = ((i * 29) % 70) - 35;
    flakes +=
      `<i style="left:${x.toFixed(1)}%;width:${size}px;height:${size}px;--dx:${drift}px;` +
      `opacity:${(0.45 + ((i * 13) % 50) / 100).toFixed(2)};animation-duration:${dur}ms;animation-delay:${delay}ms"></i>`;
  }
  wrap.innerHTML = flakes;
  document.body.appendChild(wrap);
  setTimeout(() => leagueToast(stamp, text), 2200);
  setTimeout(() => wrap.remove(), 13_500);
}

const KONAMI = [
  "ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown",
  "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight",
  "b", "a",
];

/** The quiet stuff: a console signature for anyone who opens the inspector,
 * a title that pauses the front office when you tab away, and the Konami
 * code — which gets any trade vetoed for basketball reasons. */
export function SiteEggs() {
  // Console signature.
  useEffect(() => {
    try {
      console.log(
        "%c   ●\n  ╱        OVER THE APRON\n ╱         NBA salary cap, simplified\n╺ ╺ ╺ ╺\n\n" +
          "Rules are cited where they apply. See what is modeled —\n" +
          "and what's approximate — at overtheapron.com/accuracy.\n" +
          "Catch something wrong? Say so. It goes into the review queue.",
        "color:#b4501e; font-family:ui-monospace,monospace; line-height:1.5;",
      );
    } catch {
      /* ignore */
    }
  }, []);

  // Tab away → the front office goes on hold. The real title is captured at
  // hide time (not mount time) so client-side navigation keeps working.
  useEffect(() => {
    let prev: string | null = null;
    const onVis = () => {
      if (document.hidden) {
        prev = document.title;
        document.title = "Front office on hold — Over the Apron";
      } else if (prev !== null) {
        document.title = prev;
        prev = null;
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      if (document.hidden && prev !== null) document.title = prev;
    };
  }, []);

  // The calendar's own days, and one holiday. A beat after the page settles,
  // so the slip is read rather than raced.
  useEffect(() => {
    const today = leagueToday();
    const slip = DAY_SLIPS.find((d) => d.date === today);
    const local = new Date();
    const christmas = local.getMonth() === 11 && local.getDate() === 25;
    const timer = setTimeout(() => {
      if (slip && firstToday(`cal:${slip.date}`)) leagueToast(slip.stamp ?? md(slip.date), slip.text);
      else if (christmas && firstToday("snow")) snowfall();
    }, 1600);
    if (process.env.NODE_ENV !== "production") {
      // Design preview, like __apronEggs: show any day's slip, or the snow.
      (window as unknown as Record<string, unknown>).__apronSite = {
        snowfall,
        daySlip: (iso: string) => {
          const d = DAY_SLIPS.find((x) => x.date === iso);
          if (d) leagueToast(d.stamp ?? md(d.date), d.text);
          return d ? d.text : DAY_SLIPS.map((x) => x.date);
        },
      };
    }
    return () => clearTimeout(timer);
  }, []);

  // ↑↑↓↓←→←→BA — vetoed, for basketball reasons.
  useEffect(() => {
    const veto = () => {
      if (document.querySelector(".veto-overlay")) return;
      const el = document.createElement("div");
      el.className = "veto-overlay";
      el.setAttribute("role", "status");
      el.innerHTML =
        '<div class="veto-inner"><span class="stamp veto-stamp">Vetoed</span>' +
        '<div class="veto-sub">basketball reasons · office of the commissioner</div></div>';
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 3000);
    };
    // Sliding buffer instead of an index machine: correct for every overlap
    // (Up-Up-Up-Down… still fires — key repeat happens to real people).
    const buf: string[] = [];
    let letters = "";
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const inField =
        !!target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable);
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;

      // Word eggs listen everywhere — search boxes are where people try them.
      if (/^[a-z]$/.test(k)) {
        letters = (letters + k).slice(-12);
        for (const [word, slip] of Object.entries(WORD_EGGS)) {
          if (letters.endsWith(word)) {
            letters = "";
            const [stamp, text, tone] = typeof slip === "function" ? slip() : slip;
            leagueToast(stamp, text, tone);
            break;
          }
        }
      } else {
        letters = "";
      }

      // The commissioner's code only works outside form fields.
      if (inField) return;
      buf.push(k);
      if (buf.length > KONAMI.length) buf.shift();
      if (buf.length === KONAMI.length && buf.every((x, j) => x === KONAMI[j])) {
        buf.length = 0;
        veto();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return null;
}
