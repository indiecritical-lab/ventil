import { toCents, toEuros } from "../money";
import { addMonths, byMonth, fromMonthIndex, isoMonthIndex, monthIndex, type YearMonth } from "../months";
import { computeMonthAfter, type EarlierMonth, type HistoryRow, type MonthInput, type PocketAmounts, type Settings } from "../pockets";

/** What each pocket sub-account and the main account should hold after the saved months. */

export type Pocket = keyof PocketAmounts;
export const POCKETS: Pocket[] = ["tva", "urssaf", "isCfe"];

/** Saved-month shape the planning tools need (db Entry satisfies it). */
export type PlanRow = Pick<
  HistoryRow,
  "year" | "month" | "tvaPocket" | "urssafPocket" | "isCfePocket" | "urssafDebitPaid" | "tvaPaid" | "isCfePaid"
> & { input?: { paidFromMain?: Partial<PocketAmounts> } };

export interface PocketBalance {
  opening: number;
  /** Sum of the pocket transfers of all saved months. */
  provisioned: number;
  /** Sum of what was paid out of the pocket (TVA, URSSAF debits, IS/CFE) in all saved months. */
  paid: number;
  /** Payments of this pocket's kind that the main account made itself: left out of `paid`. Set when above 0. */
  fromMain?: number;
  /** opening + provisioned - paid: what the sub-account should hold once every saved month's transfer is made. */
  expected: number;
}

export const provisionOf = (r: PlanRow, p: Pocket) =>
  p === "tva" ? Math.max(0, r.tvaPocket) : p === "urssaf" ? r.urssafPocket : r.isCfePocket;
const paidAllOf = (r: PlanRow, p: Pocket) =>
  toCents(p === "tva" ? (r.tvaPaid ?? 0) : p === "urssaf" ? r.urssafDebitPaid : (r.isCfePaid ?? 0));
/** Of a payment, the part the main account made (never more than the payment). */
const fromMainOf = (r: PlanRow, p: Pocket) => Math.min(paidAllOf(r, p), toCents(r.input?.paidFromMain?.[p] ?? 0));

/**
 * Expected balance of each pocket after the saved months (up to and including `upTo` when given).
 * Assumes each saved month's transfer was made and every tax payment came out of its pocket.
 */
export function pocketBalances(rows: PlanRow[], opening: PocketAmounts, upTo?: YearMonth): Record<Pocket, PocketBalance> {
  const limit = upTo ? monthIndex(upTo.year, upTo.month) : Infinity;
  const kept = rows.filter((r) => monthIndex(r.year, r.month) <= limit);
  const out = {} as Record<Pocket, PocketBalance>;
  for (const p of POCKETS) {
    const prov = kept.reduce((s, r) => s + toCents(provisionOf(r, p)), 0);
    // A tax paid straight from the main account did not come out of the pocket.
    const main = kept.reduce((s, r) => s + fromMainOf(r, p), 0);
    const paid = kept.reduce((s, r) => s + paidAllOf(r, p), 0) - main;
    const open = toCents(opening[p] ?? 0);
    out[p] = {
      opening: toEuros(open),
      provisioned: toEuros(prov),
      paid: toEuros(paid),
      expected: toEuros(open + prov - paid),
      ...(main > 0 ? { fromMain: toEuros(main) } : {}),
    };
  }
  return out;
}

/** Latest saved month, or null. */
export function lastSaved(rows: Pick<PlanRow, "year" | "month">[]): YearMonth | null {
  let best: YearMonth | null = null;
  for (const r of rows) if (!best || byMonth(r, best) > 0) best = { year: r.year, month: r.month };
  return best;
}

const NAME_RX: Record<Pocket, RegExp> = {
  tva: /\btva\b|\bvat\b/i,
  urssaf: /urssaf|social|cotis/i,
  isCfe: /\bis\b|imp[oô]t|\bcfe\b|corporate/i,
};

/**
 * Pockets not linked yet, matched to the Qonto sub-account whose name says TVA, URSSAF or IS/CFE.
 * Returns the full mapping when something new was matched, else null.
 */
export function guessPocketAccounts(
  accounts: { id: string; name: string }[],
  current: Settings["pocketAccounts"],
): Settings["pocketAccounts"] | null {
  const next = { ...current };
  let changed = false;
  for (const p of POCKETS) {
    if (current[p] && accounts.some((a) => a.id === current[p])) continue;
    const used = new Set(Object.values(next));
    const match = accounts.find((a) => NAME_RX[p].test(a.name) && !used.has(a.id));
    if (match) {
      next[p] = match.id;
      changed = true;
    }
  }
  return changed ? next : null;
}

/**
 * Gap between the bank and Ventil for one pocket: positive = more money than needed (could go back
 * to spendable), negative = shortfall (top up). Null when the actual balance is unknown.
 */
export function pocketGap(expected: number, actual: number | null): number | null {
  return actual === null ? null : toEuros(toCents(actual) - toCents(expected));
}

/** The pocket whose sub-account holds `p` (itself unless it shares another pocket's account). */
function pocketHolder(share: Settings["pocketShare"] | undefined, p: Pocket): Pocket {
  const h = share?.[p] ?? p;
  return share?.[h] === h || h === p ? h : p;
}

/** Pockets grouped by the sub-account that holds them, in TVA, URSSAF, IS/CFE order. */
export function pocketGroups(share: Settings["pocketShare"] | undefined): { holder: Pocket; members: Pocket[] }[] {
  const out: { holder: Pocket; members: Pocket[] }[] = [];
  for (const p of POCKETS) {
    const h = pocketHolder(share, p);
    const g = out.find((x) => x.holder === h);
    if (g) g.members.push(p);
    else out.push({ holder: h, members: [p] });
  }
  return out;
}

/** The ways three pockets can share sub-accounts (`pocketShare` values). */
export const SHARE_PRESETS = {
  none: { tva: "tva", urssaf: "urssaf", isCfe: "isCfe" },
  tvaIsCfe: { tva: "tva", urssaf: "urssaf", isCfe: "tva" },
  tvaUrssaf: { tva: "tva", urssaf: "tva", isCfe: "isCfe" },
  urssafIsCfe: { tva: "tva", urssaf: "urssaf", isCfe: "urssaf" },
  all: { tva: "tva", urssaf: "tva", isCfe: "tva" },
} as const satisfies Record<string, Settings["pocketShare"]>;
export type SharePreset = keyof typeof SHARE_PRESETS;

/** The preset matching the current sharing (by groups, whatever pocket holds them). */
export function sharePreset(share: Settings["pocketShare"] | undefined): SharePreset {
  const key = (sh: Settings["pocketShare"] | undefined) => JSON.stringify(pocketGroups(sh).map((g) => g.members));
  const k = key(share);
  return (Object.keys(SHARE_PRESETS) as SharePreset[]).find((p) => key(SHARE_PRESETS[p]) === k) ?? "none";
}

/** Several pocket balances added up (pockets sharing one sub-account). */
export function sumBalances(list: PocketBalance[]): PocketBalance {
  const add = (k: keyof PocketBalance) => toEuros(list.reduce((s, b) => s + toCents(b[k] ?? 0), 0));
  const fromMain = add("fromMain");
  return {
    opening: add("opening"),
    provisioned: add("provisioned"),
    paid: add("paid"),
    expected: add("expected"),
    ...(fromMain > 0 ? { fromMain } : {}),
  };
}

export interface MainBalance {
  opening: number;
  /** Spendable cash of the saved months counted (from the opening month on). */
  spendable: number;
  months: number;
  expected: number;
}

/** A saved month as the main account's cash sees it. */
export interface CashRow {
  year: number;
  month: number;
  spendable: number;
  totalPockets?: number;
  input?: { mainToPockets?: number };
}

/**
 * How much the main account moved in a month: the spendable cash, except that when the bank import
 * read the real transfers to and from the pockets, those replace the planned provisions.
 */
function cashDelta(r: CashRow): number {
  const real = r.input?.mainToPockets;
  if (real === undefined || r.totalPockets === undefined) return r.spendable;
  return toEuros(toCents(r.spendable) + toCents(r.totalPockets) - toCents(real));
}

/**
 * Expected balance of the main account (outside the pockets): its balance at the start of
 * `mainOpening.month` plus the spendable cash of every saved month from that month on, up to and
 * including `upTo` (default: all). Null when no opening month is set.
 */
export function mainBalance(rows: CashRow[], mainOpening: Settings["mainOpening"] | undefined, upTo?: YearMonth): MainBalance | null {
  if (!mainOpening?.month) return null;
  const from = isoMonthIndex(mainOpening.month);
  const to = upTo ? monthIndex(upTo.year, upTo.month) : Infinity;
  const kept = rows.filter((r) => monthIndex(r.year, r.month) >= from && monthIndex(r.year, r.month) <= to);
  const spend = kept.reduce((s, r) => s + toCents(cashDelta(r)), 0);
  return {
    opening: mainOpening.amount,
    spendable: toEuros(spend),
    months: kept.length,
    expected: toEuros(toCents(mainOpening.amount) + spend),
  };
}

/** Main account balance at the start of `year`/`month` (before that month), or null when not set or the month is before the opening. */
export function mainBalanceAtStart(
  rows: CashRow[],
  mainOpening: Settings["mainOpening"] | undefined,
  year: number,
  month: number,
): number | null {
  if (!mainOpening?.month || monthIndex(year, month) < isoMonthIndex(mainOpening.month)) return null;
  return mainBalance(rows, mainOpening, addMonths(year, month, -1))!.expected;
}

/** New opening balance so that the expected balance equals the actual one (reconcile). */
export function reconciledOpening(balance: PocketBalance, actual: number): number {
  return toEuros(toCents(balance.opening) + toCents(actual) - toCents(balance.expected));
}

/**
 * Main account cash carried from month to month: each saved month opens with the previous month's
 * closing balance and closes after its own spendable cash. Starts from Settings.mainOpening (months
 * before it are left out); without one, starts at 0 on the first saved month.
 */
export function cashCarry(
  rows: CashRow[],
  mainOpening: Settings["mainOpening"] | undefined,
): Map<string, { opening: number; closing: number }> {
  const start = mainOpening?.month ? isoMonthIndex(mainOpening.month) : null;
  let bal = start !== null ? toCents(mainOpening!.amount) : 0;
  const out = new Map<string, { opening: number; closing: number }>();
  for (const r of [...rows].sort(byMonth)) {
    if (start !== null && monthIndex(r.year, r.month) < start) continue;
    const opening = bal;
    bal += toCents(cashDelta(r));
    out.set(`${r.year}-${r.month}`, { opening: toEuros(opening), closing: toEuros(bal) });
  }
  return out;
}

/** Main account cash at the start of a month, and where the running total starts from. */
export interface CashCarry {
  opening: number;
  fromSettings: boolean;
  /** An unsaved month sits between the start and this month. */
  gap: boolean;
  /** First month counted (the starting balance's month, or the first saved month). */
  start: YearMonth;
}

/** Cash carried into `year`/`month` from the other saved months (`rows` must not include that month). Null before mainOpening's month. */
export function cashCarryInto(
  rows: CashRow[],
  mainOpening: Settings["mainOpening"] | undefined,
  year: number,
  month: number,
): CashCarry | null {
  const opening = cashOpeningFor(rows, mainOpening, year, month);
  if (opening === null) return null;
  const fromSettings = !!mainOpening?.month;
  const target = monthIndex(year, month);
  const from = mainOpening?.month ? isoMonthIndex(mainOpening.month) : Math.min(...rows.map((e) => monthIndex(e.year, e.month)), target);
  const saved = new Set(rows.map((e) => monthIndex(e.year, e.month)));
  let gap = false;
  for (let k = from; k < target; k++) if (!saved.has(k)) gap = true;
  return { opening, fromSettings, gap, start: fromMonthIndex(from) };
}

/** Opening cash of a month (saved or not): the closing of the saved months before it. Null before mainOpening's month. */
export function cashOpeningFor(
  rows: CashRow[],
  mainOpening: Settings["mainOpening"] | undefined,
  year: number,
  month: number,
): number | null {
  if (mainOpening?.month) return mainBalanceAtStart(rows, mainOpening, year, month);
  const before = rows.filter((r) => monthIndex(r.year, r.month) < monthIndex(year, month));
  return toEuros(before.reduce((s, r) => s + toCents(cashDelta(r)), 0));
}

/** A month as the pocket check counts it: its pocket transfers and payments, and its cash for the main account. */
export type CheckRow = PlanRow & CashRow;

/**
 * The current month simulated from what is known of it so far (an unsaved draft or the saved month): the
 * usual pocket split after the saved months before it. The month is not over, so the figures are partial.
 */
export function simulateMonth(input: MonthInput, settings: Settings, earlier: EarlierMonth[]): CheckRow {
  const r = computeMonthAfter(input, settings, earlier);
  return {
    year: input.year,
    month: input.month,
    tvaPocket: r.tvaPocket,
    urssafPocket: r.urssafPocket,
    isCfePocket: r.isCfePocket,
    urssafDebitPaid: r.urssafDebitPaid,
    tvaPaid: r.tvaPaid,
    isCfePaid: r.isCfePaid,
    spendable: r.spendable,
    totalPockets: r.totalPockets,
    input: {
      ...(input.mainToPockets === undefined ? {} : { mainToPockets: input.mainToPockets }),
      ...(input.paidFromMain ? { paidFromMain: input.paidFromMain } : {}),
    },
  };
}

/**
 * Months the pocket check counts. "close": the saved months before `current` (what the pockets should
 * hold on its 1st). "current": those, plus `current` itself as simulated (or nothing for it when null).
 */
export function checkRows<T extends CheckRow>(
  rows: T[],
  current: YearMonth,
  mode: "close" | "current",
  simulated: CheckRow | null,
): CheckRow[] {
  const cur = monthIndex(current.year, current.month);
  const before: CheckRow[] = rows.filter((r) => monthIndex(r.year, r.month) < cur);
  return mode === "current" && simulated ? [...before, simulated] : before;
}
