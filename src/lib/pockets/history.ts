/** Running totals over the saved months, and the shareholder current account position. */

import { toCents, toEuros } from "../money";
import { byMonth, monthIndex } from "../months";

/** The fields of a saved month the history totals need. */
export interface HistoryRow {
  year: number;
  month: number;
  isBase: number;
  tvaPocket: number;
  urssafPocket: number;
  isCfePocket: number;
  spendable: number;
  urssafDebitPaid: number;
  tvaPaid?: number;
  isCfePaid?: number;
  ccaIn?: number;
  ccaOut?: number;
}

/** Sum of IS bases of the months of `year` strictly before `month`. */
export function priorProfitFor(rows: Pick<HistoryRow, "year" | "month" | "isBase">[], year: number, month: number): number {
  const cents = rows.filter((r) => r.year === year && r.month < month).reduce((sum, r) => sum + toCents(r.isBase), 0);
  return toEuros(cents);
}

export interface CumulativeRow<T extends HistoryRow = HistoryRow> {
  row: T;
  /** Running totals since the first saved month. */
  tvaTotal: number;
  urssafSaved: number;
  urssafDebitsPaid: number;
  /** URSSAF saved minus debits paid: what is kept for next year's regularisation. */
  urssafBuffer: number;
  isCfeTotal: number;
  spendableTotal: number;
  /** Year-to-date IS base including this month. */
  profitYtd: number;

  ccaBalance: number;
}

/** Sorts rows chronologically and attaches running totals. */
export function cumulate<T extends HistoryRow>(rows: T[], ccaOpening = 0): CumulativeRow<T>[] {
  const sorted = [...rows].sort(byMonth);
  let tva = 0,
    saved = 0,
    paid = 0,
    isCfe = 0,
    spend = 0,
    ytd = 0,
    cca = toCents(ccaOpening);
  let currentYear: number | null = null;
  return sorted.map((row) => {
    if (row.year !== currentYear) {
      currentYear = row.year;
      ytd = 0;
    }
    tva += toCents(Math.max(0, row.tvaPocket));
    saved += toCents(row.urssafPocket);
    paid += toCents(row.urssafDebitPaid);
    isCfe += toCents(row.isCfePocket);
    spend += toCents(row.spendable);
    ytd += toCents(row.isBase);
    cca += toCents(row.ccaIn ?? 0) - toCents(row.ccaOut ?? 0);
    return {
      row,
      tvaTotal: toEuros(tva),
      urssafSaved: toEuros(saved),
      urssafDebitsPaid: toEuros(paid),
      urssafBuffer: toEuros(saved - paid),
      isCfeTotal: toEuros(isCfe),
      spendableTotal: toEuros(spend),
      profitYtd: toEuros(ytd),
      ccaBalance: toEuros(cca),
    };
  });
}

/**
 * Shareholder current account position around one month. `overdrawn` means the month repays more
 * than the account holds (saving is refused); a negative `laterLow` means a later saved repayment
 * no longer fits once this month changes.
 */
export function ccaPosition(
  rows: Pick<HistoryRow, "year" | "month" | "ccaIn" | "ccaOut">[],
  ccaOpening: number,
  year: number,
  month: number,
  ccaIn: number,
  ccaOut: number,
): { before: number; available: number; after: number; laterLow: number; overdrawn: boolean } {
  const k = monthIndex(year, month);
  const sorted = [...rows].sort(byMonth);
  let bal = toCents(ccaOpening);
  for (const r of sorted) if (monthIndex(r.year, r.month) < k) bal += toCents(r.ccaIn ?? 0) - toCents(r.ccaOut ?? 0);
  const before = bal;
  const available = before + toCents(ccaIn);
  const after = available - toCents(ccaOut);
  let run = after;
  let low = after;
  for (const r of sorted) {
    if (monthIndex(r.year, r.month) <= k) continue;
    run += toCents(r.ccaIn ?? 0) - toCents(r.ccaOut ?? 0);
    low = Math.min(low, run);
  }
  return { before: toEuros(before), available: toEuros(available), after: toEuros(after), laterLow: toEuros(low), overdrawn: after < 0 };
}
