export interface TrackerTeam { apronSalary: number; firstApronHardCapped: boolean; secondApronHardCapped: boolean }
/** `problems` is empty when all thirty teams were read and every row gives the same two apron lines. */
export function parseApronTracker(html: string): {
  byTeam: Record<string, TrackerTeam>;
  lines: { firstApron?: number; secondApron?: number };
  problems: string[];
};
