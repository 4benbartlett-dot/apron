import type { LeagueConstants } from "./types";

export interface SetOffInput {
  /** What the player earned from his new team(s) in the Salary Cap Year. */
  earned: number;
  /** His Years of Service when the first contract was terminated. */
  yearsOfServiceAtTermination: number;
  /** The first team's unearned Base Compensation for that Salary Cap Year,
   * if known: the reduction cannot exceed it. */
  owed?: number;
  /** Seasons the waiving team stretched that year's Compensation over, if it
   * did (Art. XXVII §5(a)). */
  stretchedOver?: number;
}

export interface SetOffResult {
  /** The reduction in the first team's liability for the Salary Cap Year. */
  amount: number;
  /** The same, per season of the stretch; equal to `amount` with no stretch. */
  perYear: number;
}

/**
 * Right of set-off (2023 CBA Art. XXVII §1(a)). A team that terminates a
 * contract and still owes the player has that liability reduced when he earns
 * from another professional team in a Salary Cap Year the first contract
 * covered:
 *
 *   Step 1  what he earned from the new team(s) that year
 *   Step 2  less the Minimum Annual Salary for one Year of Service (for zero,
 *           if he had none), on the scale of the Salary Cap Year the first
 *           contract was terminated in. The full annual figure, not prorated.
 *   Step 3  half of what is left, if anything is.
 *
 * `c` is the constants of the Salary Cap Year the first contract was
 * terminated in. Where the first team stretched the Compensation, each
 * stretched payment for that year is reduced equally (§5(a)).
 *
 * It is waived in most buyouts (§4; Art. II §3(p)), and that is a fact about
 * the contract, not something this function can know.
 */
export function setOff(input: SetOffInput, c: LeagueConstants): SetOffResult {
  const minimum = c.minimumSalaries[input.yearsOfServiceAtTermination <= 0 ? 0 : 1] ?? 0;
  const half = Math.max(0, input.earned - minimum) / 2;
  const amount = Math.round(input.owed != null ? Math.min(half, Math.max(0, input.owed)) : half);
  const over = Math.max(1, Math.round(input.stretchedOver ?? 1));
  return { amount, perYear: Math.round(amount / over) };
}
