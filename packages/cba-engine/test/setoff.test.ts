import { describe, expect, it } from "vitest";
import { setOff } from "../src";
import { SEASON_2025_26 as C25 } from "../src/constants/2025-26";
import { SEASON_2026_27 as C26 } from "../src/constants/2026-27";

// Art. XXVII §1(a). Milwaukee waived Damian Lillard in July 2025 and stretched
// the $112.6 million it owed him over five seasons. He signed with Portland
// for $14,104,000 in 2025-26. Bobby Marks (ESPN, Jul 17, 2025): the formula
// is "Lillard's new salary with the Blazers, subtracting the one-year vet
// minimum, and dividing that amount in half."
describe("right of set-off", () => {
  it("is half of what he earns above the one-year minimum of the year he was waived", () => {
    const r = setOff({ earned: 14_104_000, yearsOfServiceAtTermination: 13, stretchedOver: 5 }, C25);
    expect(C25.minimumSalaries[1]).toBe(2_048_494);
    expect(r.amount).toBe(6_027_753);
    // §5(a): each stretched payment for that year is reduced equally.
    expect(r.perYear).toBe(1_205_551);
  });

  it("is nothing when he earns the minimum or less", () => {
    expect(setOff({ earned: 2_048_494, yearsOfServiceAtTermination: 5 }, C25).amount).toBe(0);
    expect(setOff({ earned: 636_435, yearsOfServiceAtTermination: 2 }, C25).amount).toBe(0);
  });

  it("subtracts the full annual minimum, not a prorated one", () => {
    // Kevin Porter Jr.: waived by Milwaukee Oct 19, 2026, signed with Orlando
    // Nov 25 for 138 days of his own minimum, $2,431,769.
    const r = setOff({ earned: 2_431_769, yearsOfServiceAtTermination: 6 }, C26);
    expect(r.amount).toBe(Math.round((2_431_769 - 2_185_116) / 2));
    expect(r.amount).toBe(123_327);
    expect(r.perYear).toBe(123_327);
  });

  it("uses the rookie minimum for a player waived with no Years of Service", () => {
    const earned = 3_000_000;
    expect(setOff({ earned, yearsOfServiceAtTermination: 0 }, C26).amount).toBe(Math.round((earned - C26.minimumSalaries[0]!) / 2));
    expect(setOff({ earned, yearsOfServiceAtTermination: 1 }, C26).amount).toBe(Math.round((earned - C26.minimumSalaries[1]!) / 2));
  });

  it("cannot take more than the first team still owed", () => {
    expect(setOff({ earned: 30_000_000, yearsOfServiceAtTermination: 8, owed: 1_000_000 }, C26).amount).toBe(1_000_000);
  });
});
