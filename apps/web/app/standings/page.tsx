import { StandingsBoard } from "@/components/StandingsBoard";
import { STANDINGS_SIMS, leagueOutlook } from "@/lib/standingsOutlook";

export default function StandingsPage() {
  return <StandingsBoard outlook={leagueOutlook()} sims={STANDINGS_SIMS} />;
}
