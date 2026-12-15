import { mathSettings, DEFAULT_INPUT, type AmountBasis, type MonthInput, type PocketAmounts, type Settings } from "@/lib/pockets";
import type { Entry } from "@/lib/server/db";
import type { MonthLines } from "@/lib/bank/transactions";
import { labelKeys, sameCategories } from "@/lib/categories";
import type { RevenueEstimate } from "@/lib/planning/invoice-estimate";
import { numberToInput, parseNumber } from "../ui";
import { assetToForm, parseAssets, type AssetForm } from "./AssetsField";
import { categoriesToForm, parseCategories, type CategoryForm } from "./CategoriesField";
import type { ImportResult } from "./ImportPanel";

/** The month form as typed: amounts are strings until they parse. */
export interface MonthForm {
  revenue: string;
  revenueBasis: AmountBasis;
  expenses: string;
  expensesBasis: AmountBasis;
  /** Effective VAT rate on expenses set by an import (mixed rates); null = settings rate. */
  expensesTvaRate: number | null;
  netRemuneration: string;
  urssafDebitPaid: string;
  tvaPaid: string;
  isCfePaid: string;
  ccaIn: string;
  ccaOut: string;
  /** Other cash in / out (capital, loan, placement): cash only, no profit or pockets. */
  otherIn: string;
  otherOut: string;
  /** Bank loan, share capital and dividends received: cash in, no TVA (dividends may count for IS). */
  loanIn: string;
  capitalIn: string;
  dividendsIn: string;
  /** Real money sent from the main account to the pockets and taxes (bank import); "" when unknown. */
  mainToPockets?: string;
  /** Part of the taxes and URSSAF paid that the main account paid itself (bank import); not typed. */
  paidFromMain?: Partial<PocketAmounts> | null;
  /** Skip this month's URSSAF provision. */
  skipUrssaf: boolean;
  /** Skip this month's IS provision (caught up later). Missing in drafts kept before it existed. */
  skipIs?: boolean;
  /** Equipment bought this month (part of expenses), depreciated for IS. */
  assets: AssetForm[];
  /** Expenses HT per category, set by the bank import (kept as is when typing). */
  categories: CategoryForm[];
  note: string;
}

/** Revenue pre-filled from invoices, with the figure it replaced (put back if the month has none). */
export type ShownEstimate = RevenueEstimate & { replaced: { revenue: string; basis: AmountBasis } };

/** Unsaved edits of one month, kept in this browser until saved or discarded. */
export interface Draft {
  form: MonthForm;
  pendingLines?: MonthLines | null;
  estimate?: ShownEstimate | null;
}

/** A month not saved yet starts empty: every figure at 0 (revenue may then come from invoices). */
export const BLANK_INPUT: Omit<MonthInput, "year" | "month"> = { ...DEFAULT_INPUT, revenue: 0, expenses: 0, netRemuneration: 0 };

const optional = (n: number | undefined) => (n ? numberToInput(n) : "");

export function formFrom(
  input: Omit<MonthInput, "year" | "month">,
  note: string | null = null,
  labels: Record<string, string> = {},
): MonthForm {
  return {
    revenue: numberToInput(input.revenue),
    revenueBasis: input.revenueBasis,
    expenses: numberToInput(input.expenses),
    expensesBasis: input.expensesBasis,
    expensesTvaRate: input.expensesTvaRate ?? null,
    netRemuneration: numberToInput(input.netRemuneration),
    urssafDebitPaid: optional(input.urssafDebitPaid),
    tvaPaid: optional(input.tvaPaid),
    isCfePaid: optional(input.isCfePaid),
    ccaIn: optional(input.ccaIn),
    ccaOut: optional(input.ccaOut),
    otherIn: optional(input.otherIn),
    otherOut: optional(input.otherOut),
    loanIn: optional(input.loanIn),
    capitalIn: optional(input.capitalIn),
    dividendsIn: optional(input.dividendsIn),
    mainToPockets: input.mainToPockets !== undefined ? String(input.mainToPockets) : "",
    paidFromMain: input.paidFromMain ?? null,
    skipUrssaf: !!input.skipUrssaf,
    skipIs: !!input.skipIs,
    assets: (input.assets ?? []).map(assetToForm),
    categories: categoriesToForm(input.categories, labels),
    note: note ?? "",
  };
}

/** The form with every figure, category, piece of equipment and bank line of the month emptied. */
export function clearedFigures(f: MonthForm): MonthForm {
  return {
    ...formFrom(BLANK_INPUT),
    revenueBasis: f.revenueBasis,
    expensesBasis: f.expensesBasis,
    note: f.note,
  };
}

/** The form after applying a bank import: only the parts the import filled change. */
export function formWithImport(f: MonthForm, r: ImportResult, labels: Record<string, string>): MonthForm {
  return {
    ...f,
    ...(r.revenue && { revenue: numberToInput(r.revenue.amount), revenueBasis: r.revenue.basis }),
    ...(r.expenses && {
      expenses: numberToInput(r.expenses.amount),
      expensesBasis: r.expenses.basis,
      expensesTvaRate: r.expenses.tvaRate ?? null,
      assets: (r.assets ?? []).map(assetToForm),
    }),
    ...(r.urssafDebitPaid !== undefined && { urssafDebitPaid: numberToInput(r.urssafDebitPaid) }),
    ...(r.taxes && { tvaPaid: optional(r.taxes.tvaPaid), isCfePaid: optional(r.taxes.isCfePaid) }),
    ...(r.netRemuneration !== undefined && { netRemuneration: numberToInput(r.netRemuneration) }),
    ...(r.categories && { categories: categoriesToForm(r.categories, labels) }),
    ...(r.cca && { ccaIn: optional(r.cca.in), ccaOut: optional(r.cca.out) }),
    ...(r.other && {
      otherIn: optional(r.other.in),
      otherOut: optional(r.other.out),
      loanIn: optional(r.other.loan),
      capitalIn: optional(r.other.capital),
      dividendsIn: optional(r.other.dividends),
    }),
    mainToPockets: r.mainToPockets !== undefined ? String(r.mainToPockets) : "",
    paidFromMain: importedPaidFromMain(f.paidFromMain, r),
  };
}

/** The import replaces the main account's part of each payment it fills; the others keep theirs. */
function importedPaidFromMain(current: MonthForm["paidFromMain"], r: ImportResult): Partial<PocketAmounts> | null {
  const next = { ...(current ?? {}) };
  if (r.taxes) {
    next.tva = r.paidFromMain?.tva ?? 0;
    next.isCfe = r.paidFromMain?.isCfe ?? 0;
  }
  if (r.urssafDebitPaid !== undefined) next.urssaf = r.paidFromMain?.urssaf ?? 0;
  return cleanPaidFromMain(next) ?? null;
}

/** Only the parts above zero, or undefined when none. */
export function cleanPaidFromMain(p: Partial<PocketAmounts> | null | undefined): Partial<PocketAmounts> | undefined {
  const out = Object.fromEntries(Object.entries(p ?? {}).filter(([, v]) => typeof v === "number" && v > 0)) as Partial<PocketAmounts>;
  return Object.keys(out).length ? out : undefined;
}

const AMOUNT_FIELDS = [
  "revenue",
  "expenses",
  "netRemuneration",
  "urssafDebitPaid",
  "tvaPaid",
  "isCfePaid",
  "ccaIn",
  "ccaOut",
  "otherIn",
  "otherOut",
  "loanIn",
  "capitalIn",
  "dividendsIn",
] as const;
type AmountField = (typeof AMOUNT_FIELDS)[number];

export interface ReadForm {
  /** Each amount as parsed; null when the text is not a number. */
  parsed: Record<AmountField, number | null>;
  /** The month as it would be saved (unparsable amounts count as 0). */
  input: MonthInput;
  valid: boolean;
}

export function readForm(form: MonthForm, year: number, month: number): ReadForm {
  const parsed = Object.fromEntries(AMOUNT_FIELDS.map((k) => [k, parseNumber(form[k])])) as Record<AmountField, number | null>;
  const assets = parseAssets(form.assets);
  const categories = parseCategories(form.categories);
  const valid = Object.values(parsed).every((v) => v !== null) && assets !== null && categories !== null;
  const input: MonthInput = {
    year,
    month,
    revenue: parsed.revenue ?? 0,
    revenueBasis: form.revenueBasis,
    expenses: parsed.expenses ?? 0,
    expensesBasis: form.expensesBasis,
    ...(form.expensesTvaRate !== null ? { expensesTvaRate: form.expensesTvaRate } : {}),
    netRemuneration: parsed.netRemuneration ?? 0,
    urssafDebitPaid: parsed.urssafDebitPaid ?? 0,
    tvaPaid: parsed.tvaPaid ?? 0,
    isCfePaid: parsed.isCfePaid ?? 0,
    ccaIn: parsed.ccaIn ?? 0,
    ccaOut: parsed.ccaOut ?? 0,
    otherIn: parsed.otherIn ?? 0,
    otherOut: parsed.otherOut ?? 0,
    loanIn: parsed.loanIn ?? 0,
    capitalIn: parsed.capitalIn ?? 0,
    dividendsIn: parsed.dividendsIn ?? 0,
    // Not a typed field (it can be negative): the import writes it as a plain number.
    ...(form.mainToPockets && Number.isFinite(Number(form.mainToPockets)) ? { mainToPockets: Number(form.mainToPockets) } : {}),
    ...(cleanPaidFromMain(form.paidFromMain) ? { paidFromMain: cleanPaidFromMain(form.paidFromMain) } : {}),
    ...(form.skipUrssaf ? { skipUrssaf: true } : {}),
    ...(form.skipIs ? { skipIs: true } : {}),
    ...(assets?.length ? { assets } : {}),
    ...(categories && Object.keys(categories).length ? { categories } : {}),
  };
  return { parsed, input, valid };
}

const OPTIONAL_AMOUNTS = [
  "urssafDebitPaid",
  "tvaPaid",
  "isCfePaid",
  "ccaIn",
  "ccaOut",
  "otherIn",
  "otherOut",
  "loanIn",
  "capitalIn",
  "dividendsIn",
] as const;

/** Whether the form differs from the saved month, including a change of the settings that drive the math. */
export function differsFromSaved(
  saved: Entry,
  input: MonthInput,
  form: MonthForm,
  settings: Settings,
  labels: Record<string, string>,
): boolean {
  const s = saved.input;
  return (
    s.revenue !== input.revenue ||
    s.revenueBasis !== input.revenueBasis ||
    s.expenses !== input.expenses ||
    s.expensesBasis !== input.expensesBasis ||
    (s.expensesTvaRate ?? null) !== form.expensesTvaRate ||
    s.netRemuneration !== input.netRemuneration ||
    OPTIONAL_AMOUNTS.some((k) => (s[k] ?? 0) !== input[k]) ||
    s.mainToPockets !== input.mainToPockets ||
    JSON.stringify(cleanPaidFromMain(s.paidFromMain) ?? {}) !== JSON.stringify(input.paidFromMain ?? {}) ||
    !!s.skipUrssaf !== form.skipUrssaf ||
    !!s.skipIs !== !!form.skipIs ||
    JSON.stringify(s.assets ?? []) !== JSON.stringify(input.assets ?? []) ||
    !sameCategories(labelKeys(s.categories, labels), input.categories ?? {}) ||
    (saved.note ?? "") !== form.note.trim() ||
    JSON.stringify(mathSettings(saved.settings)) !== JSON.stringify(mathSettings({ ...saved.settings, ...settings }))
  );
}
