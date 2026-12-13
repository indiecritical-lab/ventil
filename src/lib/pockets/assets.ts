/** Equipment depreciation spread over the months, for the IS base. */

import { toCents, toEuros } from "../money";
import { monthIndex } from "../months";
import type { DatedAsset, MonthInput } from "./model";

/**
 * One asset's depreciation for a month, in cents: linear from the purchase month, prorated by month
 * rather than by day, with the cents spread so the months add up to the exact price.
 */
export function assetMonthCents(a: DatedAsset, year: number, month: number): number {
  const n = Math.max(1, Math.round(a.years * 12));
  const i = monthIndex(year, month) - monthIndex(a.year, a.month);
  if (i < 0 || i >= n) return 0;
  const ht = toCents(a.amountHt);
  return Math.round((ht * (i + 1)) / n) - Math.round((ht * i) / n);
}

/** Total depreciation of a month, in euros, over a list of dated assets. */
export function depreciationFor(assets: DatedAsset[], year: number, month: number): number {
  return toEuros(assets.reduce((sum, a) => sum + assetMonthCents(a, year, month), 0));
}

/** Assets bought in saved months strictly before (year, month), any year. */
export function priorAssetsFor(
  rows: { year: number; month: number; input?: Pick<MonthInput, "assets"> }[],
  year: number,
  month: number,
): DatedAsset[] {
  return rows
    .filter((r) => monthIndex(r.year, r.month) < monthIndex(year, month))
    .flatMap((r) => (r.input?.assets ?? []).map((a) => ({ ...a, year: r.year, month: r.month })));
}
