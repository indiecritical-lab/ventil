/**
 * Spendable cash forecast for the next months.
 *
 * Each month from the current one: a saved month keeps its own figures; a month not saved yet is
 * computed with Ventil's usual math from the average of the last 3 saved months (revenue, expenses,
 * pay), with revenue raised to the unpaid invoices due that month when they are more (or only those
 * invoices, on the "invoices only" basis). The tax and URSSAF deadlines of the month that its pocket
 * cannot cover (per the deadline calendar) are taken out of the spendable cash.
 */

import { toCents, toEuros } from "../money";
import { byMonth, fromMonthIndex, isoMonthIndex, monthIndex } from "../months";
import { computeMonthAfter, type computeMonth, type EarlierMonth, type MonthInput, type PocketAmounts, type Settings } from "../pockets";
import type { Pocket } from "./balances";
import { deadlines, type Deadline } from "./deadlines";
import type { PlanEntry } from "./projection";

export interface ForecastInvoice {
  amountTtc: number;
  dueOn: string;
  paidOn: string | null;
}

/** Saved-month shape the forecast needs (db Entry satisfies it). */
export interface ForecastEntry extends PlanEntry {
  spendable: number;
  revenue: { ht: number; ttc: number };
  expenses: { ht: number; ttc: number };
  input: Pick<MonthInput, "assets" | "paidFromMain">;
}

export type ForecastBasis = "average" | "invoices";

export interface ForecastMonth {
  year: number;
  month: number;
  /** The month is saved: its own figures are used. */
  saved: boolean;
  /** Unpaid invoices counted this month (TTC): due this month, or overdue ones in the first open month. */
  invoiced: number;
  revenueTtc: number;
  /** Where the revenue comes from. */
  revenueFrom: "saved" | "invoices" | "average";
  expensesTtc: number;
  netPay: number;
  pockets: PocketAmounts;
  /** The month's spendable cash after its pocket transfers (Ventil's usual "Disponible"). */
  spendable: number;
  /** Deadlines of the month (from today) that their pocket cannot fully cover: paid from cash. */
  topUp: number;
  /** The deadlines of the month, for detail. */
  deadlines: Deadline[];
  /** spendable - topUp. */
  net: number;
  /** Starting cash + net of this and the earlier forecast months. */
  cumulative: number;
}

export interface Forecast {
  months: ForecastMonth[];
  /** Average of the last saved months used for months not saved yet. */
  average: { revenueTtc: number; expensesTtc: number; netPay: number; months: number };
  /** Unpaid invoices counted in the forecast (TTC), and those due after it. */
  invoicedIn: number;
  invoicedAfter: number;
}

/**
 * Forecast of `count` months from the month of `today` (YYYY-MM-DD). Null when nothing is saved.
 * `start` is the cash available on the main account at the start (0 = only show what the months add).
 */
export function forecastCash(
  entries: ForecastEntry[],
  settings: Settings,
  invoices: ForecastInvoice[],
  today: string,
  count: number,
  { start = 0, basis = "average" as ForecastBasis } = {},
): Forecast | null {
  if (!entries.length) return null;
  const [ty, tm] = today.split("-").map(Number);
  const first = monthIndex(ty, tm);
  const last = first + count - 1;
  const byKey = new Map(entries.map((e) => [monthIndex(e.year, e.month), e]));
  const recent = [...entries].sort((a, b) => byMonth(b, a)).slice(0, 3);
  const avg = (f: (e: ForecastEntry) => number) => Math.round(recent.reduce((s, e) => s + toCents(f(e)), 0) / recent.length);
  const avgRev = avg((e) => e.revenue.ttc);
  const avgExpHt = avg((e) => e.expenses.ht);
  const avgExpTtc = avg((e) => e.expenses.ttc);
  const avgPay = avg((e) => e.netRemuneration);
  const expRate = avgExpHt > 0 ? Math.max(0, (avgExpTtc - avgExpHt) / avgExpHt) : settings.tvaRate;

  // Unpaid invoices by forecast month; overdue (or due before the first open month) go to the first open month.
  let firstOpen = first;
  while (firstOpen <= last && byKey.has(firstOpen)) firstOpen++;
  const invoiced = new Map<number, number>();
  let invoicedAfter = 0;
  for (const inv of invoices) {
    if (inv.paidOn) continue;
    const [y, m] = inv.dueOn.split("-").map(Number);
    const k = Math.max(monthIndex(y, m), firstOpen);
    if (k > last) invoicedAfter += toCents(inv.amountTtc);
    else invoiced.set(k, (invoiced.get(k) ?? 0) + toCents(inv.amountTtc));
  }

  // Months not saved yet, computed in order so the IS threshold and URSSAF floor carry through the year.
  const earlier: EarlierMonth[] = [...entries];
  const computed = new Map<number, ReturnType<typeof computeMonth> & { from: ForecastMonth["revenueFrom"]; inv: number }>();
  const lastSavedKey = Math.max(...entries.map((e) => monthIndex(e.year, e.month)));
  // From the month after the last saved one (so a gap before today still feeds the year's IS threshold).
  for (let k = Math.min(lastSavedKey + 1, first); k <= last; k++) {
    if (byKey.has(k)) continue;
    const { year, month } = fromMonthIndex(k);
    const inv = invoiced.get(k) ?? 0;
    const useInvoices = basis === "invoices" || inv >= avgRev;
    const revenue = k < first ? avgRev : useInvoices ? inv : avgRev;
    const input: MonthInput = {
      year,
      month,
      revenue: toEuros(revenue),
      revenueBasis: "TTC",
      expenses: toEuros(avgExpHt),
      expensesBasis: "HT",
      expensesTvaRate: expRate,
      netRemuneration: toEuros(avgPay),
    };
    const r = computeMonthAfter(input, settings, earlier);
    earlier.push({
      year,
      month,
      isBase: r.isBase,
      urssafPocket: r.urssafPocket,
      urssafImposed: r.urssafImposed,
      urssafDebt: r.urssafDebt,
      isSkipped: r.isSkipped,
      isCatchUp: r.isCatchUp,
    });
    computed.set(k, { ...r, from: useInvoices && k >= first ? "invoices" : "average", inv });
  }

  const pocketsOf = (k: number): PocketAmounts | null => {
    const c = computed.get(k);
    return c ? { tva: c.tvaPocket, urssaf: c.urssafPocket, isCfe: c.isCfePocket } : null;
  };
  const { year: ly, month: lm } = fromMonthIndex(last);
  const endIso = `${ly}-${String(lm).padStart(2, "0")}-31`;
  const dls = deadlines(entries, settings, today, count + 1, (y, m) => pocketsOf(monthIndex(y, m))).filter((d) => d.date <= endIso);

  // What each pocket cannot cover is paid from cash; that cash refills the pocket's shortfall for later deadlines.
  const extra: Record<Pocket, number> = { tva: 0, urssaf: 0, isCfe: 0 };
  const topUps = new Map<number, number>();
  for (const d of dls) {
    const amount = toCents(d.amount);
    if (amount <= 0) continue;
    const available = Math.max(0, toCents(d.balanceBefore) + extra[d.pocket]);
    const short = Math.max(0, amount - available);
    if (!short) continue;
    extra[d.pocket] += short;
    const [y, m] = d.date.split("-").map(Number);
    topUps.set(monthIndex(y, m), (topUps.get(monthIndex(y, m)) ?? 0) + short);
  }

  let cum = toCents(start);
  const months: ForecastMonth[] = [];
  for (let k = first; k <= last; k++) {
    const { year, month } = fromMonthIndex(k);
    const e = byKey.get(k);
    const c = computed.get(k)!;
    const spendable = toCents(e ? e.spendable : c.spendable);
    const topUp = topUps.get(k) ?? 0;
    cum += spendable - topUp;
    months.push({
      year,
      month,
      saved: !!e,
      invoiced: toEuros(e ? 0 : c.inv),
      revenueTtc: e ? e.revenue.ttc : c.revenue.ttc,
      revenueFrom: e ? "saved" : c.from,
      expensesTtc: e ? e.expenses.ttc : c.expenses.ttc,
      netPay: e ? e.netRemuneration : c.netRemuneration,
      pockets: e
        ? { tva: e.tvaPocket, urssaf: e.urssafPocket, isCfe: e.isCfePocket }
        : { tva: c.tvaPocket, urssaf: c.urssafPocket, isCfe: c.isCfePocket },
      spendable: toEuros(spendable),
      topUp: toEuros(topUp),
      deadlines: dls.filter((d) => isoMonthIndex(d.date) === k),
      net: toEuros(spendable - topUp),
      cumulative: toEuros(cum),
    });
  }
  const invoicedIn = [...invoiced.values()].reduce((a, b) => a + b, 0);
  return {
    months,
    average: { revenueTtc: toEuros(avgRev), expensesTtc: toEuros(avgExpTtc), netPay: toEuros(avgPay), months: recent.length },
    invoicedIn: toEuros(invoicedIn),
    invoicedAfter: toEuros(invoicedAfter),
  };
}
