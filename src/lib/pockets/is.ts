/** IS on a month's profit, and the catch-up of months whose IS was skipped. */

import { toCents, toEuros } from "../money";
import { fromMonthIndex, monthIndex } from "../months";
import type { HistoryRow } from "./history";
import type { Settings } from "./model";

/**
 * IS on one month's profit. The exercise is taken as the calendar year: the reduced rate covers the
 * first `isReducedThreshold` euros of year-to-date profit, the normal rate the rest. Real IS is
 * computed once on the yearly result, so this only spreads the provision over the months.
 */
export function computeIsCents(
  baseCents: number,
  priorProfitCents: number,
  s: Pick<Settings, "isReducedRate" | "isNormalRate" | "isReducedThreshold">,
): { reduced: number; normal: number; amount: number } {
  const taxable = Math.max(0, baseCents);
  const room = Math.max(0, toCents(s.isReducedThreshold) - Math.max(0, priorProfitCents));
  const reduced = Math.min(taxable, room);
  const normal = taxable - reduced;
  const amount = Math.round(reduced * s.isReducedRate + normal * s.isNormalRate);
  return { reduced, normal, amount };
}

/** A month whose IS was not set aside. */
export interface IsSkip {
  year: number;
  month: number;
  amount: number;
}

/**
 * Last month index of the exercise (year, month) belongs to: December of its calendar year, or of
 * `firstExerciseEnd` for a long first exercise.
 */
function exerciseEndIndex(settings: Pick<Settings, "firstExerciseEnd" | "taxRegime">, year: number): number {
  const fe = settings.taxRegime === "IR" ? 0 : settings.firstExerciseEnd;
  return monthIndex(fe && fe >= year ? fe : year, 12);
}

/**
 * Last month that catches up a skipped month's IS: the end of its exercise, or, when the skipped month
 * closes the exercise, April of the next year (the balance is due on 15 May).
 */
export function isCatchUpEnd(settings: Pick<Settings, "firstExerciseEnd" | "taxRegime">, year: number, month: number): number {
  const end = exerciseEndIndex(settings, year);
  return end > monthIndex(year, month) ? end : monthIndex(fromMonthIndex(end).year + 1, 4);
}

/**
 * What the months after each skip should have caught up by the end of (year, month), in cents: each
 * skipped amount spread evenly over the months from the next one to its catch-up end.
 */
export function isCatchUpTargetCents(
  skips: IsSkip[],
  settings: Pick<Settings, "firstExerciseEnd" | "taxRegime">,
  year: number,
  month: number,
): { targetCents: number; owedCents: number; until: number } {
  const k = monthIndex(year, month);
  let target = 0,
    owed = 0,
    until = 0;
  for (const s of skips) {
    const i = monthIndex(s.year, s.month);
    if (i >= k || s.amount <= 0) continue;
    const end = isCatchUpEnd(settings, s.year, s.month);
    const n = Math.max(1, end - i);
    const cents = toCents(s.amount);
    target += Math.round((cents * Math.min(n, k - i)) / n);
    owed += cents;
    until = Math.max(until, end);
  }
  return { targetCents: target, owedCents: owed, until };
}

/** Skipped IS of the months before (year, month), and what earlier months caught up. */
export function isEarlierFor(
  rows: (Pick<HistoryRow, "year" | "month"> & { isSkipped?: number; isCatchUp?: number })[],
  year: number,
  month: number,
): { skips: IsSkip[]; caughtUp: number } {
  const k = monthIndex(year, month);
  const earlier = rows.filter((r) => monthIndex(r.year, r.month) < k);
  return {
    skips: earlier.filter((r) => (r.isSkipped ?? 0) > 0).map((r) => ({ year: r.year, month: r.month, amount: r.isSkipped ?? 0 })),
    caughtUp: toEuros(earlier.reduce((sum, r) => sum + toCents(r.isCatchUp ?? 0), 0)),
  };
}
