import {
  MATH_SETTING_KEYS,
  mathKeysFor,
  type FixedAsset,
  type MonthInput,
  type Settings,
  type UrssafDebt,
  type UrssafImposed,
} from "./pockets";

/** Change log of saved months: which inputs and math settings changed, and how the transfers moved. */

/** Month inputs followed in the log, in display order. */
const LOG_INPUT_FIELDS = [
  "revenue",
  "revenueBasis",
  "expenses",
  "expensesBasis",
  "expensesTvaRate",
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
  "skipUrssaf",
  "skipIs",
  "assets",
  "categories",
  "note",
] as const;

export type LogInputField = (typeof LOG_INPUT_FIELDS)[number];
export type LogSettingField = `settings.${(typeof MATH_SETTING_KEYS)[number]}`;
export type LogField = LogInputField | LogSettingField;

export type LogValue = number | string | boolean | null | FixedAsset[] | Record<string, number>;

export interface FieldChange {
  field: LogField;
  before: LogValue;
  after: LogValue;
}

/** The month's transfers, to show how a change moved them. */
export interface LogResults {
  tva: number;
  urssaf: number;
  isCfe: number;
  spendable: number;
}

export type ChangeAction = "create" | "update" | "delete";

export interface ChangeRecord {
  id: number;
  year: number;
  month: number;
  action: ChangeAction;
  changes: FieldChange[];
  before: LogResults | null;
  after: LogResults | null;
  /** ISO date-time in UTC. */
  at: string;
}

/** What the log compares for one saved month. */
export type MonthSnapshot = Record<LogField, LogValue>;

export function snapshotOf(input: MonthInput, note: string | null | undefined, settings: Settings): MonthSnapshot {
  const snap: Partial<MonthSnapshot> = {
    revenue: input.revenue,
    revenueBasis: input.revenueBasis,
    expenses: input.expenses,
    expensesBasis: input.expensesBasis,
    expensesTvaRate: input.expensesTvaRate ?? null,
    netRemuneration: input.netRemuneration,
    urssafDebitPaid: input.urssafDebitPaid ?? 0,
    tvaPaid: input.tvaPaid ?? 0,
    isCfePaid: input.isCfePaid ?? 0,
    ccaIn: input.ccaIn ?? 0,
    ccaOut: input.ccaOut ?? 0,
    otherIn: input.otherIn ?? 0,
    otherOut: input.otherOut ?? 0,
    loanIn: input.loanIn ?? 0,
    capitalIn: input.capitalIn ?? 0,
    dividendsIn: input.dividendsIn ?? 0,
    skipUrssaf: !!input.skipUrssaf,
    skipIs: !!input.skipIs,
    assets: input.assets?.length ? input.assets.map((a) => ({ label: a.label, amountHt: a.amountHt, years: a.years })) : null,
    categories: input.categories && Object.keys(input.categories).length ? (sortKeys(input.categories) as Record<string, number>) : null,
    note: note?.trim() ? note.trim() : null,
  };
  for (const k of mathKeysFor(settings))
    snap[`settings.${k}`] =
      k === "urssafImposed" ? imposedText(settings.urssafImposed) : k === "urssafDebts" ? debtsText(settings.urssafDebts) : settings[k];
  return snap as MonthSnapshot;
}

/** An imposed URSSAF échéancier as one line for the log ("2027 : 2 → 3600, 5 → 3600"), null when off. */
function imposedText(u: UrssafImposed | undefined): string | null {
  const debits = (u?.debits ?? []).filter((d) => d.amount > 0).sort((a, b) => a.month - b.month);
  if (!u?.year || !debits.length) return null;
  return `${u.year} : ${debits.map((d) => `${d.month} → ${d.amount}`).join(", ")}${u.from ? ` (dès ${u.from})` : ""}`;
}

/** URSSAF debts as one line for the log ("1470 → 2027-01-05 (3)"), null when none. */
function debtsText(debts: UrssafDebt[] | undefined): string | null {
  const list = (debts ?? []).filter((d) => d.amount > 0);
  if (!list.length) return null;
  return list.map((d) => `${d.label ? `${d.label} ` : ""}${d.amount} → ${d.due} (${d.saveMonths})`).join(", ");
}

function sortKeys(o: Partial<Record<string, number>>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(o)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)),
  ) as Record<string, number>;
}

/** Empty values (0, "", null, no equipment) are left out when a month is created or deleted. */
function isEmpty(v: LogValue): boolean {
  return v === null || v === 0 || v === false || v === "" || (Array.isArray(v) && v.length === 0);
}

const same = (a: LogValue, b: LogValue) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Fields that differ between two snapshots. On create (no `before`) or delete (no `after`) only the
 * filled-in inputs are listed, without the settings, which would only repeat the defaults.
 */
export function diffSnapshots(before: MonthSnapshot | null, after: MonthSnapshot | null): FieldChange[] {
  const out: FieldChange[] = [];
  if (!before && !after) return out;
  if (!before || !after) {
    const snap = (before ?? after)!;
    for (const field of LOG_INPUT_FIELDS) {
      if (isEmpty(snap[field])) continue;
      out.push({ field, before: before ? snap[field] : null, after: after ? snap[field] : null });
    }
    return out;
  }
  const fields: LogField[] = [...LOG_INPUT_FIELDS, ...MATH_SETTING_KEYS.map((k) => `settings.${k}` as const)];
  for (const field of fields) {
    // Snapshots logged before a field existed lack it: read its empty value.
    const b = before[field] === undefined && field in ADDED_LATER ? ADDED_LATER[field as keyof typeof ADDED_LATER] : before[field];
    if (!same(b, after[field])) out.push({ field, before: b, after: after[field] });
  }
  return out;
}

/** Fields added after the log started, with the value an older snapshot meant. */
const ADDED_LATER = {
  otherIn: 0,
  otherOut: 0,
  loanIn: 0,
  capitalIn: 0,
  dividendsIn: 0,
  skipUrssaf: false,
  skipIs: false,
  "settings.motherDaughter": false,
  "settings.motherDaughterRate": 0.05,
  "settings.urssafImposed": null,
  "settings.urssafDebts": null,
  "settings.urssafSmooth": false,
} as const satisfies Partial<Record<LogField, LogValue>>;

/** Results that moved by at least a cent. */
export function movedResults(before: LogResults | null, after: LogResults | null): (keyof LogResults)[] {
  if (!before || !after) return [];
  return (["tva", "urssaf", "isCfe", "spendable"] as const).filter((k) => Math.abs(before[k] - after[k]) >= 0.005);
}

/** Kind of value a field holds, for display. */
export function fieldKind(field: LogField): "amount" | "rate" | "basis" | "bool" | "assets" | "categories" | "text" {
  if (field === "revenueBasis" || field === "expensesBasis") return "basis";
  if (
    field === "expensesTvaRate" ||
    field === "settings.tvaRate" ||
    field === "settings.urssafRate" ||
    field === "settings.isReducedRate" ||
    field === "settings.isNormalRate" ||
    field === "settings.tmi" ||
    field === "settings.motherDaughterRate"
  )
    return "rate";
  if (
    field === "settings.cfeExempt" ||
    field === "settings.motherDaughter" ||
    field === "settings.urssafSmooth" ||
    field === "skipUrssaf" ||
    field === "skipIs"
  )
    return "bool";
  if (field === "assets") return "assets";
  if (field === "categories") return "categories";
  if (
    field === "note" ||
    field === "settings.legalForm" ||
    field === "settings.taxRegime" ||
    field === "settings.urssafImposed" ||
    field === "settings.urssafDebts"
  )
    return "text";
  return "amount";
}
