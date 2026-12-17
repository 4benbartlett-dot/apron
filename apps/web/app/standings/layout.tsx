import type { Metadata } from "next";
import { SITE } from "@/lib/seo";
import { teamNickname } from "@/lib/league";
import { projectedFirst } from "@/lib/standingsOutlook";

export const metadata: Metadata = {
  alternates: { canonical: `${SITE}/standings` },
  title: "NBA Standings Predictor 2026-27: Projected Standings & Playoff Odds",
  description: `Projected 2026-27 NBA standings: every team's record, playoff odds and title odds, simulated 5,000 times. The ${teamNickname(projectedFirst("East"))} and ${teamNickname(projectedFirst("West"))} project to finish first.`,
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
