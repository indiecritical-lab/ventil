/** URSSAF pocket: the minimum-contribution floor, an imposed échéancier, debts and the lissage. */

import { toCents, toEuros } from "../money";
import { monthIndex } from "../months";
import type { HistoryRow } from "./history";
import type { UrssafDebt, UrssafImposed } from "./model";

/** Where the URSSAF pocket stands against an imposed échéancier, for one month. */
export interface ImposedStatus {
  /** What the next debit needs saved, with the earlier debits, since the start of the first debit's period. */
  target: number;
  /** What the earlier months of that span put in the pocket. */
  saved: number;
  /** Months left to save it, this one included: the missing part is spread over them. */
  monthsLeft: number;
  /** Extra above the pay reserve this month adds (0 when the pay reserve is enough). */
  topUp: number;
  /** Next debit funded by this month's transfer (year, month, amount), or null after the last one. */
  next: { year: number; month: number; amount: number } | null;
}

/**
 * The imposed échéancier, read as funding periods: each debit is saved evenly over the months between the
 * previous debit and itself (quarterly 5 Feb: November, December, January; the month's transfer is made after
 * it closes, so a debit is funded by the months before it). The first debit's period is as long as the gap to
 * the second (12 months if it is alone). Null when no échéancier applies to (year, month): before the first
 * period or after the échéancier's year.
 */
export function imposedTarget(
  imposed: UrssafImposed | undefined,
  year: number,
  month: number,
): { start: number; targetCents: number; needCents: number; monthsLeft: number; next: ImposedStatus["next"] } | null {
  if (!imposed || !imposed.year) return null;
  const debits = imposed.debits.filter((d) => d.month >= 1 && d.month <= 12 && d.amount > 0).sort((a, b) => a.month - b.month);
  if (!debits.length) return null;
  const allAt = debits.map((d) => monthIndex(imposed.year, d.month));
  const gap = (i: number) => (i > 0 ? allAt[i] - allAt[i - 1] : debits.length > 1 ? allAt[1] - allAt[0] : 12);
  // Each debit's period, cut at the `from` month; a debit with no month left in it is not saved for.
  const from = /^\d{4}-\d{2}$/.test(imposed.from ?? "")
    ? monthIndex(Number(imposed.from!.slice(0, 4)), Number(imposed.from!.slice(5, 7)))
    : -Infinity;
  const periods = debits.map((d, i) => ({ d, at: allAt[i], first: Math.max(allAt[i] - gap(i), from) })).filter((p) => p.first < p.at);
  if (!periods.length) return null;
  const at = periods.map((p) => p.at);
  const start = periods[0].first;
  const k = monthIndex(year, month);
  if (k < start || k > monthIndex(imposed.year, 12)) return null;
  let target = 0;
  let next: ImposedStatus["next"] = null;
  for (const p of periods) {
    const n = p.at - p.first;
    const done = Math.min(n, Math.max(0, k - p.first + 1));
    target += Math.round((toCents(p.d.amount) * done) / n);
    if (!next && k < p.at) next = { year: imposed.year, month: p.d.month, amount: p.d.amount };
  }
  // What the next debit needs in all (with the earlier ones), and the months left to save it, this one included.
  const nextAt = at.find((a) => a > k);
  const needCents = periods.reduce((sum, p) => (nextAt === undefined || p.at <= nextAt ? sum + toCents(p.d.amount) : sum), 0);
  const monthsLeft = nextAt === undefined ? 1 : nextAt - k;
  return { start, targetCents: target, needCents, monthsLeft, next };
}

/** The imposed échéancier's even share of one month in cents (no catch-up), 0 outside it. */
export function imposedShareCents(imposed: UrssafImposed | undefined, year: number, month: number): number {
  const t = imposedTarget(imposed, year, month);
  if (!t) return 0;
  const prev = month === 1 ? imposedTarget(imposed, year - 1, 12) : imposedTarget(imposed, year, month - 1);
  return t.targetCents - (prev?.targetCents ?? 0);
}

/** Where the URSSAF pocket stands against the debts being saved for, for one month. */
export interface DebtStatus {
  /** What the next debt needs saved, with the debts due before it. */
  target: number;
  /** What earlier months already put aside for them. */
  saved: number;
  /** Months left before it is due, this one included: the missing part is spread over them. */
  monthsLeft: number;
  /** This month's part, added to the pocket. */
  part: number;
  /** Next debt due from this month on. */
  next: { label: string; amount: number; due: string } | null;
}

/** Month index of a YYYY-MM-DD date. */
const dueIndex = (due: string) => monthIndex(Number(due.slice(0, 4)), Number(due.slice(5, 7)));

/**
 * The URSSAF debts, read like the échéancier: each one is saved evenly over the `saveMonths` months
 * before its due month (a debt due in January saved over 3 months: October, November, December).
 * A debt already due, or saved over months that are past, is wanted in full at once. Null outside
 * the span from the first saving month to the last due month.
 */
export function debtTarget(
  debts: UrssafDebt[] | undefined,
  year: number,
  month: number,
): { start: number; targetCents: number; needCents: number; monthsLeft: number; next: DebtStatus["next"] } | null {
  const list = (debts ?? []).filter((d) => d.amount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d.due));
  if (!list.length) return null;
  const k = monthIndex(year, month);
  const n = (d: UrssafDebt) => Math.max(1, Math.round(d.saveMonths || 1));
  const start = Math.min(...list.map((d) => dueIndex(d.due) - n(d)));
  const end = Math.max(...list.map((d) => dueIndex(d.due)));
  if (k < start || k > end) return null;
  let target = 0;
  for (const d of list) {
    const from = dueIndex(d.due) - n(d);
    const done = Math.min(n(d), Math.max(0, k - from + 1));
    target += Math.round((toCents(d.amount) * done) / n(d));
  }
  const next = list.filter((d) => dueIndex(d.due) >= k).sort((a, b) => a.due.localeCompare(b.due))[0];
  // The next debt and those due before it, over the months left until its due month (at least this one).
  const nextDue = next ? dueIndex(next.due) : end;
  const needCents = list.reduce((sum, d) => (dueIndex(d.due) <= nextDue ? sum + toCents(d.amount) : sum), 0);
  const monthsLeft = Math.max(1, nextDue - k);
  return {
    start,
    targetCents: target,
    needCents,
    monthsLeft,
    next: next ? { label: next.label, amount: next.amount, due: next.due } : null,
  };
}

/** The debts' even share of one month in cents (no catch-up), 0 outside them. */
export function debtShareCents(debts: UrssafDebt[] | undefined, year: number, month: number): number {
  const t = debtTarget(debts, year, month);
  if (!t) return 0;
  const prev = month === 1 ? debtTarget(debts, year - 1, 12) : debtTarget(debts, year, month - 1);
  return t.targetCents - (prev?.targetCents ?? 0);
}

/**
 * For the lissage: the debts due up to the échéancier's next debit (all of them, even those whose saving
 * period has not begun), and each due date as a checkpoint with the months left to reach it.
 */
export function smoothUrssaf(
  debts: UrssafDebt[] | undefined,
  year: number,
  month: number,
  imposed: { monthsLeft: number },
): { debtNeedCents: number; checkpoints: { needCents: number; months: number }[]; next: DebtStatus["next"] } | null {
  const k = monthIndex(year, month);
  const horizon = k + imposed.monthsLeft;
  const list = (debts ?? []).filter((d) => d.amount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d.due) && dueIndex(d.due) <= horizon);
  if (!list.length) return null;
  const upcoming = list.filter((d) => dueIndex(d.due) >= k).sort((a, b) => a.due.localeCompare(b.due));
  if (!upcoming.length) return null;
  const cents = (upTo: number) => list.reduce((sum, d) => (dueIndex(d.due) <= upTo ? sum + toCents(d.amount) : sum), 0);
  const checkpoints = upcoming.map((d) => ({ needCents: cents(dueIndex(d.due)), months: Math.max(1, dueIndex(d.due) - k) }));
  const next = upcoming[0];
  return { debtNeedCents: cents(horizon), checkpoints, next: { label: next.label, amount: next.amount, due: next.due } };
}

/** URSSAF pockets of the saved months from `start` (a month index) to just before (year, month), any year. */
export function imposedSavedFor(
  rows: (Pick<HistoryRow, "year" | "month" | "urssafPocket"> & { urssafDebt?: Pick<DebtStatus, "part"> | null })[],
  start: number,
  year: number,
  month: number,
): number {
  const k = monthIndex(year, month);
  const cents = rows
    .filter((r) => {
      const i = monthIndex(r.year, r.month);
      return i >= start && i < k;
    })
    .reduce((sum, r) => sum + toCents(r.urssafPocket) - toCents(r.urssafDebt?.part ?? 0), 0);
  return toEuros(cents);
}

/** What the saved months from `start` to just before (year, month) put aside for the debts. */
export function debtSavedFor(
  rows: (Pick<HistoryRow, "year" | "month"> & { urssafDebt?: Pick<DebtStatus, "part"> | null })[],
  start: number,
  year: number,
  month: number,
): number {
  const k = monthIndex(year, month);
  const cents = rows
    .filter((r) => {
      const i = monthIndex(r.year, r.month);
      return i >= start && i < k;
    })
    .reduce((sum, r) => sum + toCents(r.urssafDebt?.part ?? 0), 0);
  return toEuros(cents);
}

/** URSSAF reserve and number of the earlier saved months of the same year. */
export interface PriorUrssaf {
  saved: number;
  months: number;
}

/**
 * URSSAF pocket in cents, with the minimum-contribution floor. The floor is absorbed rather than
 * added: a month only tops up what the year-to-date reserve lacks to reach the year-to-date minimum.
 */
export function computeUrssafCents(
  payReserveCents: number,
  prior: { savedCents: number; months: number },
  minAnnual: number,
): { pocket: number; topUp: number; minYtd: number } {
  const minYtd = Math.round((toCents(minAnnual) * (prior.months + 1)) / 12);
  const topUp = Math.max(0, minYtd - prior.savedCents - payReserveCents);
  return { pocket: payReserveCents + topUp, topUp, minYtd };
}

/**
 * URSSAF reserve and count of the saved months of `year` strictly before `month`, for the minimum floor.
 * An imposed échéancier's extra is left out: it is an advance, not contributions toward the minimum.
 */
export function priorUrssafFor(
  rows: (Pick<HistoryRow, "year" | "month" | "urssafPocket"> & {
    urssafImposed?: Pick<ImposedStatus, "topUp"> | null;
    urssafDebt?: Pick<DebtStatus, "part"> | null;
  })[],
  year: number,
  month: number,
): PriorUrssaf {
  const earlier = rows.filter((r) => r.year === year && r.month < month);
  const cents = earlier.reduce(
    (sum, r) => sum + toCents(r.urssafPocket) - toCents(r.urssafImposed?.topUp ?? 0) - toCents(r.urssafDebt?.part ?? 0),
    0,
  );
  return { saved: toEuros(cents), months: earlier.length };
}
