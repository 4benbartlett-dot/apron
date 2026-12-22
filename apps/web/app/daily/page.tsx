import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DAILY_DAYS, DAILY_LINES } from "@apron/data";
import { SITE } from "@/lib/seo";
import { TRADES_PER_DAY, dayFor, leagueDay } from "@/lib/dailyShared";
import { DAILY_ON } from "@/lib/dailyOn";
import { DailyGame } from "@/components/DailyGame";

type Search = Promise<{ d?: string | string[] }>;

/** The day a shared link names, if it is a day that has trades and has come. */
function askedDay(d: string | string[] | undefined): string | null {
  const day = Array.isArray(d) ? d[0] : d;
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > leagueDay()) return null;
  return DAILY_DAYS.some((x) => x.date === day) ? day : null;
}

const DESCRIPTION =
  "Five real NBA trades a day, each between two real rosters. Would the league approve it, and if not, which rule of the collective bargaining agreement stops it? One answer each, then the ruling with its article and section.";

// The card a link unfurls into shows the day's first trade, so the image's
// address carries the day. A shared result links to its own day (?d=), and a
// friend opens the five the sender played.
export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  if (!DAILY_ON) redirect("/");
  const asked = askedDay((await searchParams).d);
  const day = dayFor(DAILY_DAYS, asked ?? leagueDay());
  const title = asked && day ? `The Daily No. ${day.n}: five NBA trades. Are they legal?` : "The Daily: five NBA trades. Is each one legal? — Over the Apron";
  const image = `/api/og?daily=${day?.date ?? "today"}&v=2`;
  return {
    title,
    description: DESCRIPTION,
    alternates: { canonical: `${SITE}/daily` },
    openGraph: { title, description: DESCRIPTION, url: `${SITE}/daily`, images: [image] },
    twitter: { card: "summary_large_image", title, description: DESCRIPTION, images: [image] },
  };
}

export default async function DailyPage({ searchParams }: { searchParams: Search }) {
  // A temporary redirect: links people shared still open the site, and the
  // address is kept for when the Daily is back.
  if (!DAILY_ON) redirect("/");
  const asked = askedDay((await searchParams).d);
  // Only the day on screen is sent to the browser, so tomorrow's answers are
  // not in the page for anyone who looks. The page is rendered per request.
  const today = leagueDay();
  const current = dayFor(DAILY_DAYS, today);
  const day = dayFor(DAILY_DAYS, asked ?? today);
  const played = DAILY_DAYS.filter((d) => d.date <= today);
  const i = day ? played.findIndex((d) => d.date === day.date) : -1;
  const earlier = i > 0 ? played[i - 1]!.date : null;
  const next = i >= 0 && i < played.length - 1 ? played[i + 1]!.date : null;

  return (
    <div className="mx-auto max-w-4xl pb-12">
      <div className="mb-6">
        <div className="label !text-[11px] text-[var(--accent-ink)]">The Daily</div>
        <h1 className="mt-2 text-[clamp(26px,4.5vw,40px)] font-bold leading-[1.05] tracking-tight">Five trades. Is each one legal?</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
          {TRADES_PER_DAY} real trades between real rosters, every day. For each, either the league would approve it or exactly one rule stops it. You
          get one answer per trade, and the ruling straight after: the one the{" "}
          <Link href="/" className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text)]">
            trade board
          </Link>{" "}
          gives, with the article and section.
        </p>
      </div>

      {day ? (
        <DailyGame
          key={day.date}
          day={day}
          lines={DAILY_LINES}
          isToday={day.date === current?.date}
          earlier={earlier}
          later={next ? (next === current?.date ? "today" : next) : null}
        />
      ) : (
        <div className="panel px-5 py-12 text-center text-sm text-[var(--muted)]">No trades have been filed yet.</div>
      )}

      <div className="mt-8 border-t border-[var(--border)] pt-5 text-[12.5px] leading-relaxed text-[var(--muted)]">
        <p>
          Salaries are this season&rsquo;s. Payroll is the figure the aprons are measured on; the bar shows it against the salary cap, the tax line and
          the two aprons, and the mark is where the trade would leave it. The note under a player says how and when he got where he is. Every rule that
          can be the answer is in the{" "}
          <Link href="/rules" className="font-semibold text-[var(--accent-ink)] hover:underline">
            rules index
          </Link>
          . From the keyboard: 1 to 6 to answer, the arrow keys to move between trades.
        </p>
      </div>
    </div>
  );
}
