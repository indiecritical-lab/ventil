import { isoMonthIndex, monthIndex } from "../months";
import { toCents } from "../money";

/** The invoice fields the month estimate needs (a subset of the stored invoice). */
export interface EstimateInvoice {
  amountTtc: number;
  dueOn: string;
  paidOn: string | null;
}

export interface RevenueEstimate {
  /** Cash expected or received in the month, TTC, in euros. */
  amount: number;
  /** Invoices counted. */
  count: number;
  /** Of which unpaid and past their due date (still expected, counted in the current month). */
  overdue: number;
}

/**
 * Revenue a month is expected to collect, from the tracked invoices, until the bank import gives the
 * real figure. Rules (cash basis, so TTC):
 * - a paid invoice counts in the month it was paid;
 * - an unpaid invoice counts in the month it is due;
 * - an unpaid invoice already past due counts in the current month (it is still expected), never in
 *   an earlier one.
 * Returns null when no invoice falls in the month.
 */
export function invoiceEstimate(invoices: EstimateInvoice[], year: number, month: number, today: string): RevenueEstimate | null {
  const target = monthIndex(year, month);
  const current = isoMonthIndex(today);
  let cents = 0;
  let count = 0;
  let overdue = 0;
  for (const inv of invoices) {
    let k: number;
    let late = false;
    if (inv.paidOn) k = isoMonthIndex(inv.paidOn);
    else {
      k = isoMonthIndex(inv.dueOn);
      late = inv.dueOn < today;
      if (k < current) k = current;
    }
    if (k !== target) continue;
    cents += toCents(inv.amountTtc);
    count++;
    if (late) overdue++;
  }
  return count ? { amount: cents / 100, count, overdue } : null;
}
