import type { Metadata } from "next";
import { SITE } from "@/lib/seo";

export const metadata: Metadata = {
  alternates: { canonical: `${SITE}/transactions` },
  title: "NBA Transactions 2026-27: Every Trade, Signing & Waiver",
  description:
    "Every 2026-27 NBA transaction by date: trades, signings, waivers, options and extensions, with the players and picks in each deal. Updated through the season.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
