import type { Metadata } from "next";
import Link from "next/link";
import { DAILY_LINES, DAILY_PUZZLES } from "@apron/data";
import { SITE } from "@/lib/seo";
import { MAX_GUESSES, leagueDay, puzzleFor } from "@/lib/dailyShared";
import { DailyGame } from "@/components/DailyGame";

type Search = Promise<{ d?: string | string[] }>;

/** The day a shared link names, if it is a day that has a puzzle and has come. */
function askedDay(d: string | string[] | undefined): string | null {
  const day = Array.isArray(d) ? d[0] : d;
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > leagueDay()) return null;
  return DAILY_PUZZLES.some((p) => p.date === day) ? day : null;
}

const DESCRIPTION =
  "One real NBA trade a day, between two real rosters. Would the league approve it, and if not, which rule of the collective bargaining agreement stops it? Three guesses, then the ruling with its article and section.";

// The card a link unfurls into shows the day's trade, so the image's address
// carries the day. A shared result links to its own day (?d=), and a friend
// opens the trade the sender played.
export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const asked = askedDay((await searchParams).d);
  const p = asked ? DAILY_PUZZLES.find((x) => x.date === asked) : puzzleFor(DAILY_PUZZLES, leagueDay());
  const title = asked && p ? `The Daily No. ${p.n}: one NBA trade. Is it legal?` : "The Daily: one NBA trade a day. Is it legal? — Over the Apron";
  const image = `/api/og?daily=${p?.date ?? "today"}&v=1`;
  return {
    title,
    description: DESCRIPTION,
    alternates: { canonical: `${SITE}/daily` },
    openGraph: { title, description: DESCRIPTION, url: `${SITE}/daily`, images: [image] },
    twitter: { card: "summary_large_image", title, description: DESCRIPTION, images: [image] },
  };
}

export default async function DailyPage({ searchParams }: { searchParams: Search }) {
  const asked = askedDay((await searchParams).d);
  // Only the days that have come are sent to the browser, so tomorrow's
  // answer is not in the page for anyone who looks.
  const today = leagueDay();
  const played = DAILY_PUZZLES.filter((p) => p.date <= today);
  const puzzles = played.length ? played : DAILY_PUZZLES.slice(0, 1);
  return (
    <div className="mx-auto max-w-4xl pb-12">
      <div className="mb-6">
        <div className="label !text-[11px] text-[var(--accent-ink)]">The Daily</div>
        <h1 className="mt-2 text-[clamp(26px,4.5vw,40px)] font-bold leading-[1.05] tracking-tight">One trade. Is it legal?</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
          A real trade between two real rosters, every day. Either the league would approve it, or exactly one rule stops it. You get{" "}
          {MAX_GUESSES} guesses at which, and a wrong guess tells you why it was wrong. The answer is the one the{" "}
          <Link href="/" className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text)]">
            trade board
          </Link>{" "}
          gives, with the article and section.
        </p>
      </div>

      <DailyGame puzzles={puzzles} lines={DAILY_LINES} initialDay={asked} />

      <div className="mt-8 border-t border-[var(--border)] pt-5 text-[12.5px] leading-relaxed text-[var(--muted)]">
        <p>
          Salaries are this season&rsquo;s. Payroll is the figure the aprons are measured on; the bar shows it against the salary cap, the tax line and
          the two aprons, and the mark is where the trade would leave it. The note under a player says how and when he got where he is. Every rule that
          can be the answer is in the{" "}
          <Link href="/rules" className="font-semibold text-[var(--accent-ink)] hover:underline">
            rules index
          </Link>
          . Press 1 to 6 to answer from the keyboard.
        </p>
      </div>
    </div>
  );
}
