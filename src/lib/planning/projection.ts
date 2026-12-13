import { toCents, toEuros } from "../money";
import { effectiveSchedule, rulesOf } from "../legal-forms";
import { type EstimateInvoice, invoiceEstimate } from "./invoice-estimate";
import { byMonth, fromMonthIndex, monthIndex } from "../months";
import { RENTAL_SOCIAL_LEVIES, type Settings, computeIsCents } from "../pockets";
import { type PlanRow } from "./balances";

/** Year-end projection: profit, tax and URSSAF regularisation extrapolated from the saved months. */

/** Saved-month shape for the projection and calendar (db Entry satisfies it). */
export interface PlanEntry extends PlanRow {
  isBase: number;
  isAmount: number;
  /** Contributions really owed (the pocket without an imposed échéancier's advance); older rows lack it. */
  urssafOwed?: number;
  /** IS a skipped month did not set aside, and the catch-up of later months; older rows lack them. */
  isSkipped?: number;
  isCatchUp?: number;
  cfeProvision: number;
  netRemuneration: number;
  revenue: { ht: number };
  expenses: { ht: number };
}

/**
 * Annual tax on a full year's profit. IS: reduced rate up to the threshold, normal rate above.
 * IR: the owner's marginal rate (plus 17.2% social levies on an SCI's rental profit).
 */
function annualIs(
  profit: number,
  s: Pick<Settings, "isReducedRate" | "isNormalRate" | "isReducedThreshold"> & Partial<Pick<Settings, "taxRegime" | "tmi" | "legalForm">>,
): number {
  if (s.taxRegime === "IR")
    return toEuros(Math.round(Math.max(0, toCents(profit)) * ((s.tmi ?? 0) + (s.legalForm === "SCI" ? RENTAL_SOCIAL_LEVIES : 0))));
  return toEuros(computeIsCents(toCents(profit), 0, s).amount);
}

export interface YearFigures {
  revenueHt: number;
  expensesHt: number;
  netPay: number;
  /** Sum of the monthly IS bases (profit for IS). */
  profit: number;
  /** IS set aside month by month. */
  isProvisioned: number;
  cfeProvisioned: number;
  /** Pay reserve + minimum top-ups (without an imposed échéancier's advance): Ventil's estimate of the year's real contributions. */
  urssaf: number;
  urssafDebits: number;
}

export interface YearProjection {
  /** The calendar year, or the closing year of a long first exercise. */
  year: number;
  /** A calendar year, or the long first exercise (fromYear to year). */
  kind: "year" | "exercise";
  fromYear: number;
  /** Months the estimate is averaged from when the period has no saved month (a future year); empty otherwise. */
  basisMonths: { year: number; month: number }[];
  /** Estimated months whose revenue comes from the invoices expected then. */
  invoiceMonths: number;
  /** Average net pay per month of the saved months the estimate uses. */
  averagePay: number;
  /** The estimated months use a planned pay instead of the average. */
  payPlanned: boolean;
  /** Some estimated debits were assumed equal to the contributions (a year with no saved month and no échéancier). */
  assumedDebits: boolean;
  /** Saved months of the year. */
  savedMonths: number;
  /** Months of the year (from the first saved one to December) that are estimated from the average. */
  estimatedMonths: number;
  actual: YearFigures;
  projected: YearFigures;
  /** Annual IS on the projected profit. */
  isProjected: number;
  /** IS still to set aside this year (projected IS - IS provisioned so far). */
  isToProvision: number;
  cfeAnnual: number;
  /** Projected URSSAF contributions - projected provisional debits: owed (> 0) or refunded (< 0) next year. */
  urssafRegularisation: number;
  /** Projected profit - projected IS: what could be distributed as dividends (before reserves). */
  netResult: number;
}

const sumBy = <T>(rows: T[], f: (r: T) => number) => toEuros(rows.reduce((s, r) => s + toCents(f(r)), 0));

function figures(rows: PlanEntry[]): YearFigures {
  return {
    revenueHt: sumBy(rows, (r) => r.revenue.ht),
    expensesHt: sumBy(rows, (r) => r.expenses.ht),
    netPay: sumBy(rows, (r) => r.netRemuneration),
    profit: sumBy(rows, (r) => r.isBase),
    isProvisioned: sumBy(rows, (r) => r.isAmount),
    cfeProvisioned: sumBy(rows, (r) => r.cfeProvision),
    urssaf: sumBy(rows, (r) => r.urssafOwed ?? r.urssafPocket),
    urssafDebits: sumBy(rows, (r) => r.urssafDebitPaid),
  };
}

/**
 * Months URSSAF takes money. TNS: monthly on the 5th or the 20th, or quarterly (5 Feb, May, Aug, Nov).
 * Assimilé salarié (DSN): monthly, or quarterly in Jan, Apr, Jul, Oct (the quarter just ended).
 */
export function isUrssafDebitMonth(schedule: Settings["urssafSchedule"], month: number): boolean {
  if (schedule === "quarterly") return month % 3 === 2;
  if (schedule === "dsnQuarterly") return month % 3 === 1;
  return true;
}

/** The imposed échéancier's debit of (year, month), or null when no échéancier covers that year. */
export function imposedDebit(settings: Pick<Settings, "urssafImposed">, year: number, month: number): number | null {
  const u = settings.urssafImposed;
  if (!u?.year || u.year !== year || !u.debits.some((d) => d.amount > 0)) return null;
  return u.debits.find((d) => d.month === month)?.amount ?? 0;
}

/** Last non-zero URSSAF debit of the saved months up to `year` (the current échéancier amount), or 0. */
export function lastUrssafDebit(rows: PlanRow[], year = Infinity): number {
  const sorted = [...rows].filter((r) => r.year <= year).sort((a, b) => byMonth(b, a));
  return sorted.find((r) => r.urssafDebitPaid > 0)?.urssafDebitPaid ?? 0;
}

/** One month of a projected period. */
type Ym = { year: number; month: number };

/** Months of a calendar year, January to December. */
const yearMonths = (year: number): Ym[] => Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1 }));

/**
 * Projects a period from its saved months. Saved months count as they are; every other month of the
 * period (from `from` on) is estimated from the average of `basis`. URSSAF debits of the estimated
 * months repeat the last recorded debit, or follow the imposed échéancier when one covers the year.
 * The IS reduced-rate threshold is prorated to the period length (a long first exercise).
 */
function projectPeriod(
  entries: PlanEntry[],
  settings: Settings,
  months: Ym[],
  basis: PlanEntry[],
  meta: Pick<YearProjection, "year" | "kind" | "fromYear">,
  opts: ProjectionOptions = {},
): YearProjection | null {
  if (!basis.length || !months.length) return null;
  const keys = new Set(months.map((m) => monthIndex(m.year, m.month)));
  const rows = entries.filter((e) => keys.has(monthIndex(e.year, e.month))).sort(byMonth);
  const saved = new Set(rows.map((r) => monthIndex(r.year, r.month)));
  const savedYears = new Set(rows.map((r) => r.year));
  const estimated = months.filter((m) => !saved.has(monthIndex(m.year, m.month)));
  const actual = figures(rows);
  const avg = figures(basis);
  const n = basis.length;
  const missing = estimated.length;
  const perMonth = (total: number) => Math.round(toCents(total) / n);
  const scale = (a: number, b: number) => toEuros(toCents(a) + Math.round((toCents(b) * missing) / n));
  const schedule = effectiveSchedule(settings.legalForm, settings.urssafSchedule);
  const rules = rulesOf(settings.legalForm);

  // Each estimated month: the average month, with its revenue from the invoices expected that month
  // when there are some, and the planned pay (and its contributions) when one is given.
  const avgRev = perMonth(avg.revenueHt);
  const avgPay = perMonth(avg.netPay);
  const avgUrssaf = perMonth(avg.urssaf);
  const avgProfit = perMonth(avg.profit);
  const payPlanned = opts.payPerMonth !== undefined && opts.payPerMonth !== null && settings.taxRegime !== "IR";
  const pay = payPlanned ? toCents(opts.payPerMonth!) : avgPay;
  const urssafM = payPlanned ? Math.round(pay * settings.urssafRate) : avgUrssaf;
  let rev = 0,
    profit = 0,
    urssaf = 0,
    debits = 0,
    invoiceMonths = 0,
    assumedDebits = false;
  const urssafByYear = new Map<number, number>();
  for (const m of estimated) {
    const inv = opts.invoices && opts.today ? invoiceEstimate(opts.invoices, m.year, m.month, opts.today) : null;
    const revM = inv ? Math.round(toCents(inv.amount) / (1 + settings.tvaRate)) : avgRev;
    if (inv) invoiceMonths++;
    rev += revM;
    urssaf += urssafM;
    urssafByYear.set(m.year, (urssafByYear.get(m.year) ?? 0) + urssafM);
    profit += avgProfit + (revM - avgRev) - (pay - avgPay) - (urssafM - avgUrssaf);
    // Debits: the imposed échéancier when one covers the year; in a year with saved months, the last debit
    // repeats; in a year with none, URSSAF is assumed to debit what the year owes (no regularisation).
    const imposed = imposedDebit(settings, m.year, m.month);
    if (imposed !== null) debits += toCents(imposed);
    else if (savedYears.has(m.year)) debits += isUrssafDebitMonth(schedule, m.month) ? toCents(lastUrssafDebit(entries, m.year)) : 0;
    else {
      debits += urssafM;
      assumedDebits = true;
    }
  }
  // A year with no saved month still owes the minimum contributions.
  if (rules.minimumContributions && settings.urssafMinAnnual > 0)
    for (const [y, cents] of urssafByYear) {
      if (savedYears.has(y)) continue;
      const topUp = Math.max(0, toCents(settings.urssafMinAnnual) - cents);
      urssaf += topUp;
      profit -= topUp;
      if (imposedDebit(settings, y, 1) === null) debits += topUp;
    }
  const projected: YearFigures = {
    revenueHt: toEuros(toCents(actual.revenueHt) + rev),
    expensesHt: scale(actual.expensesHt, avg.expensesHt),
    netPay: toEuros(toCents(actual.netPay) + pay * missing),
    profit: toEuros(toCents(actual.profit) + profit),
    isProvisioned: scale(actual.isProvisioned, avg.isProvisioned),
    cfeProvisioned: scale(actual.cfeProvisioned, avg.cfeProvisioned),
    urssaf: toEuros(toCents(actual.urssaf) + urssaf),
    urssafDebits: toEuros(toCents(actual.urssafDebits) + debits),
  };
  const length = meta.kind === "exercise" ? months.length : 12;
  const isProjected = annualIs(projected.profit, { ...settings, isReducedThreshold: (settings.isReducedThreshold * length) / 12 });
  const calendarYears = new Set(months.map((m) => m.year)).size;
  return {
    ...meta,
    savedMonths: rows.length,
    estimatedMonths: missing,
    basisMonths: rows.length ? [] : basis.map((b) => ({ year: b.year, month: b.month })),
    invoiceMonths,
    averagePay: toEuros(avgPay),
    payPlanned,
    assumedDebits,
    actual,
    projected,
    isProjected,
    isToProvision: toEuros(Math.max(0, toCents(isProjected) - toCents(actual.isProvisioned))),
    cfeAnnual: settings.cfeExempt ? 0 : toEuros(toCents(settings.cfeMonthly) * 12 * calendarYears),
    urssafRegularisation: toEuros(toCents(projected.urssaf) - toCents(projected.urssafDebits)),
    netResult: toEuros(Math.max(0, toCents(projected.profit)) - toCents(isProjected)),
  };
}

/** What the card can add to a projection: invoices expected in estimated months, and a planned monthly pay. */
export interface ProjectionOptions {
  invoices?: EstimateInvoice[];
  /** YYYY-MM-DD, to place overdue unpaid invoices in the current month. */
  today?: string;
  /** Net pay per estimated month instead of the average of the saved months (IS only). */
  payPerMonth?: number | null;
}

/**
 * Projects the calendar year from its saved months: each month from the first saved one to December
 * that is not saved is assumed to look like the average saved month of the year. URSSAF debits of
 * the missing months repeat the last recorded debit. Null when the year has no saved month.
 */
export function projectYear(entries: PlanEntry[], settings: Settings, year: number, opts: ProjectionOptions = {}): YearProjection | null {
  const rows = entries.filter((e) => e.year === year);
  if (!rows.length) return null;
  const first = Math.min(...rows.map((r) => r.month));
  return projectPeriod(
    entries,
    settings,
    yearMonths(year).filter((m) => m.month >= first),
    rows,
    { year, kind: "year", fromYear: year },
    opts,
  );
}

/** The last three saved months before `year` (the recent average a future year is estimated from). */
function recentBefore(entries: PlanEntry[], year: number): PlanEntry[] {
  return entries
    .filter((e) => e.year < year)
    .sort((a, b) => byMonth(b, a))
    .slice(0, 3);
}

/**
 * Projects any calendar year: from its saved months when it has some, otherwise (a year after the
 * last saved month) all twelve months estimated from the average of the last three saved months.
 */
export function projectAnyYear(
  entries: PlanEntry[],
  settings: Settings,
  year: number,
  opts: ProjectionOptions = {},
): YearProjection | null {
  const own = projectYear(entries, settings, year, opts);
  if (own) return own;
  if (!entries.some((e) => e.year < year) || entries.some((e) => e.year > year)) return null;
  return projectPeriod(entries, settings, yearMonths(year), recentBefore(entries, year), { year, kind: "year", fromYear: year }, opts);
}

/**
 * Projects a long first exercise (first saved month to 31 December of settings.firstExerciseEnd) as
 * one period: its IS is computed once, with the reduced-rate threshold prorated to its length.
 * Null without a long first exercise (IR, or firstExerciseEnd not after the first saved year).
 */
export function projectFirstExercise(entries: PlanEntry[], settings: Settings, opts: ProjectionOptions = {}): YearProjection | null {
  const fe = settings.firstExerciseEnd;
  if (settings.taxRegime === "IR" || !fe || !entries.length) return null;
  const first = [...entries].sort(byMonth)[0];
  if (fe <= first.year) return null;
  const months: Ym[] = [];
  for (let k = monthIndex(first.year, first.month); k <= monthIndex(fe, 12); k++) months.push(fromMonthIndex(k));
  const keys = new Set(months.map((m) => monthIndex(m.year, m.month)));
  const inPeriod = entries.filter((e) => keys.has(monthIndex(e.year, e.month)));
  return projectPeriod(entries, settings, months, inPeriod, { year: fe, kind: "exercise", fromYear: first.year }, opts);
}
