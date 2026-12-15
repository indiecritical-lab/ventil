/** Settings, month input and month result of the pocket math, with their defaults. */

import type { LegalForm } from "../legal-forms";
import type { DebtStatus, ImposedStatus } from "./urssaf";

export const TVA_RATES = [0.2, 0.1, 0.055, 0] as const;

export type AmountBasis = "TTC" | "HT";

/** URSSAF reserve rate presets for a TNS manager: first year with ACRE, then the usual rate. */
export const URSSAF_PRESETS = { acre: 0.3, standard: 0.45 } as const;

/**
 * Minimum TNS contributions for 2026, owed even without pay (artisan / commerçant / libéral non
 * réglementé, after the first two years). Breakdown and sources in docs/MATH.md.
 */
export const URSSAF_MIN_ANNUAL_2026 = 1_255;

/** Social levies on an SCI's rental profit taxed at IR. */
export const RENTAL_SOCIAL_LEVIES = 0.172;

/** An échéancier imposed by URSSAF: the debits of `year`, by month (amount in euros). */
export interface UrssafImposed {
  year: number;
  debits: { month: number; amount: number }[];
  /**
   * First month (YYYY-MM) that saves for the échéancier: earlier months, and what they put in the pocket, are
   * left out, and a debit only gets the months of its period from then on. Empty: from the first period's start.
   */
  from?: string;
}

/** A sum owed to URSSAF besides the provisional debits, saved evenly over `saveMonths` months before it is due. */
export interface UrssafDebt {
  label: string;
  amount: number;
  /** Due date, YYYY-MM-DD. */
  due: string;
  saveMonths: number;
}

export interface PocketAmounts {
  tva: number;
  urssaf: number;
  isCfe: number;
}

export interface Settings {
  /** Drives the social rules: TNS or assimilé salarié, contribution floor, URSSAF schedule (see legal-forms.ts). */
  legalForm: LegalForm;
  /**
   * IS: corporate tax, provisioned in the IS pocket. IR: the profit is taxed in the owner's income tax
   * at `tmi`, provisioned in the same pocket; a TNS manager then pays contributions on the profit.
   */
  taxRegime: "IS" | "IR";
  /** Rate on revenue, and on expenses unless the month sets its own. */
  tvaRate: number;
  /** Share of net pay set aside for URSSAF. */
  urssafRate: number;
  /** Yearly minimum contributions (cotisations minimales); 0 turns the floor off. */
  urssafMinAnnual: number;
  /**
   * The provisional debits URSSAF actually announced for one year (its échéancier), when they differ from
   * what the pay would call for. While set, the URSSAF pocket is kept on target for each debit; year 0
   * or no debit turns it off. See `imposedTarget`.
   */
  urssafImposed: UrssafImposed;
  /** URSSAF debts to pay off (arrears, a past regularisation), saved in the pocket on top of the rest. See `debtTarget`. */
  urssafDebts: UrssafDebt[];
  /**
   * Lissage: the debts due before the next échéancier debit and that debit are saved as one even amount per
   * month, rather than each debt in full first. Never below what a debt needs by its due date.
   */
  urssafSmooth: boolean;
  isReducedRate: number;
  isNormalRate: number;
  /** Yearly profit taxed at the reduced rate. */
  isReducedThreshold: number;
  cfeMonthly: number;
  cfeExempt: boolean;
  /** Shareholder current account (CCA) balance before the first saved month. */
  ccaOpening: number;
  /** What each pocket already held before the first saved month. */
  pocketOpening: PocketAmounts;
  /** TNS: monthly on the 5th or 20th, or quarterly. Assimilé salarié (DSN): the 15th after the pay, or quarterly. */
  urssafSchedule: "monthly5" | "monthly20" | "quarterly" | "dsn15" | "dsnQuarterly";
  tvaFiling: "monthly" | "quarterly";
  /** In the simplified regime (CA12 and two acomptes) until it ends on 1 January 2027. */
  tvaSimplified: boolean;
  tvaDueDay: number;
  /** Year a first exercise longer than twelve months closes on 31 December; 0 when it is already closed. */
  firstExerciseEnd: number;
  /** Share capital plus premiums, for the 10% dividend allowance of a TNS manager. */
  capitalSocial: number;
  /** The owner's marginal income tax rate. */
  tmi: number;
  /** Qonto account id of each pocket, for the balance check. Empty when not linked. */
  pocketAccounts: { tva: string; urssaf: string; isCfe: string; main?: string };
  /** Which pocket's sub-account holds each pocket, when the bank offers fewer sub-accounts. */
  pocketShare: Record<keyof PocketAmounts, keyof PocketAmounts>;
  /** Main account balance at the start of `month` (YYYY-MM). Empty month means not set. */
  mainOpening: { amount: number; month: string };
  /** Health check items the user confirmed are right as they are. */
  healthConfirmed: string[];
  /** Day the business opened (YYYY-MM-DD; older values YYYY-MM): months before its month can't be opened. Empty when not set. */
  businessStart: string;
  /**
   * Régime mère-fille (CGI art. 145 and 216), at IS: dividends received from a subsidiary held at least
   * 5% for two years are exempt, except a quote-part of fees taxed in the profit.
   */
  motherDaughter: boolean;
  /** That quote-part: 5%, or 1% inside a tax-integrated group. */
  motherDaughterRate: number;
  /** Length the accountant's software wants for account numbers in the FEC (706 → 706000 at 6); 0 keeps them as they are. */
  fecAccountLength: number;
}

/** Settings that change the pocket math; the rest is tracking and planning. */
export const MATH_SETTING_KEYS = [
  "legalForm",
  "taxRegime",
  "tmi",
  "tvaRate",
  "urssafRate",
  "urssafMinAnnual",
  "urssafImposed",
  "urssafDebts",
  "urssafSmooth",
  "isReducedRate",
  "isNormalRate",
  "isReducedThreshold",
  "cfeMonthly",
  "cfeExempt",
  "motherDaughter",
  "motherDaughterRate",
] as const satisfies readonly (keyof Settings)[];

type MathSettings = Partial<Pick<Settings, (typeof MATH_SETTING_KEYS)[number]>>;

/** The math part of the settings, to tell whether a saved month's snapshot is out of date. */
export function mathSettings(s: Settings): MathSettings {
  return Object.fromEntries(mathKeysFor(s).map((k) => [k, s[k]])) as MathSettings;
}

/** The TMI only changes the math at IR (at IS it only feeds the pay simulator); the mère-fille regime only at IS. */
export function mathKeysFor(s: Pick<Settings, "taxRegime">): (typeof MATH_SETTING_KEYS)[number][] {
  const ir = s.taxRegime === "IR";
  return MATH_SETTING_KEYS.filter((k) => (k === "tmi" ? ir : k === "motherDaughter" || k === "motherDaughterRate" ? !ir : true));
}

/** Quote-part of fees and charges on dividends under the mère-fille regime (CGI art. 216): 5%, or 1% in a tax group. */
/** Marginal income tax rates (TMI) of the French scale. */
export const TMI_OPTIONS = [0, 0.11, 0.3, 0.41, 0.45];

export const MOTHER_DAUGHTER_RATES = [0.05, 0.01] as const;

/**
 * Equipment (immobilisation) bought in a month. Its price stays in the month's expenses, so the TVA
 * and the cash are unchanged, but for IS the HT price is depreciated linearly over `years`.
 */
export interface FixedAsset {
  label: string;
  amountHt: number;
  years: number;
}

export interface DatedAsset extends FixedAsset {
  year: number;
  month: number;
}

/** Equipment up to this HT unit price can be expensed at once (BOI-BIC-CHG-20-30-10). */
export const ASSET_THRESHOLD_HT = 500;
export const DEFAULT_ASSET_YEARS = 3;
export const ASSET_YEAR_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export const DEFAULT_SETTINGS: Settings = {
  legalForm: "SARL",
  taxRegime: "IS",
  tvaRate: 0.2,
  urssafRate: URSSAF_PRESETS.standard,
  urssafMinAnnual: URSSAF_MIN_ANNUAL_2026,
  urssafImposed: { year: 0, debits: [] },
  urssafDebts: [],
  urssafSmooth: false,
  isReducedRate: 0.15,
  isNormalRate: 0.25,
  isReducedThreshold: 42_500,
  cfeMonthly: 100,
  cfeExempt: false,
  ccaOpening: 0,
  pocketOpening: { tva: 0, urssaf: 0, isCfe: 0 },
  pocketAccounts: { tva: "", urssaf: "", isCfe: "" },
  pocketShare: { tva: "tva", urssaf: "urssaf", isCfe: "isCfe" },
  mainOpening: { amount: 0, month: "" },
  urssafSchedule: "monthly5",
  tvaFiling: "monthly",
  tvaSimplified: false,
  tvaDueDay: 15,
  firstExerciseEnd: 0,
  capitalSocial: 1_000,
  tmi: 0.3,
  healthConfirmed: [],
  businessStart: "",
  motherDaughter: false,
  motherDaughterRate: 0.05,
  fecAccountLength: 0,
};

export interface MonthInput {
  year: number;
  month: number;
  revenue: number;
  revenueBasis: AmountBasis;
  expenses: number;
  expensesBasis: AmountBasis;
  /** Set when the month's expenses mix TVA rates (from the bank import). */
  expensesTvaRate?: number;
  netRemuneration: number;
  /** What was actually paid out of each pocket this month. Tracking only. */
  urssafDebitPaid?: number;
  tvaPaid?: number;
  isCfePaid?: number;
  /** Money put into, or taken back from, the shareholder current account. */
  ccaIn?: number;
  ccaOut?: number;
  /** Cash that is neither revenue, expense, CCA, loan, capital nor dividends: savings, grants. */
  otherIn?: number;
  otherOut?: number;
  /** Money in from a bank loan (account 164): cash only, no TVA, no profit. */
  loanIn?: number;
  /** Share capital paid in (account 1013): cash only. */
  capitalIn?: number;
  /**
   * Dividends received from a subsidiary (account 761): no TVA. At IS, only the quote-part counts in
   * the profit when the company uses the parent-subsidiary regime (`motherDaughter`), else all of it.
   */
  dividendsIn?: number;
  /**
   * What really left the main account for the pockets this month (net: money sent back from a pocket
   * counts negative), plus taxes and URSSAF paid straight from the main account. Read from the bank
   * import; unset when unknown. Only the main account's cash uses it: the pockets keep their planned
   * provisions, so the pocket check still says what each one should hold.
   */
  mainToPockets?: number;
  /**
   * Part of `tvaPaid`, `urssafDebitPaid` and `isCfePaid` that left the main account rather than the
   * pocket (read from the bank import). The pocket check does not take it out of the pocket.
   */
  paidFromMain?: Partial<PocketAmounts>;
  /**
   * Transfer nothing to the URSSAF pocket this month. The contributions on the pay still lower the IS
   * base, and the minimum-contribution floor catches up in the following months.
   */
  skipUrssaf?: boolean;
  /**
   * Set nothing aside for IS (or IR) this month. The tax is still owed on the month's profit: the
   * missed amount is caught up evenly over the following months, by the end of the exercise.
   * The CFE provision stays.
   */
  skipIs?: boolean;
  /** Equipment included in `expenses`, depreciated for IS instead of deducted at once. */
  assets?: FixedAsset[];
  /** Expenses HT per category, from the bank import. Tracking only. */
  categories?: Partial<Record<string, number>>;
}

export const DEFAULT_INPUT: Omit<MonthInput, "year" | "month"> = {
  revenue: 12_000,
  revenueBasis: "TTC",
  expenses: 2_400,
  expensesBasis: "TTC",
  netRemuneration: 3_500,
  urssafDebitPaid: 0,
  tvaPaid: 0,
  isCfePaid: 0,
  ccaIn: 0,
  ccaOut: 0,
  otherIn: 0,
  otherOut: 0,
  loanIn: 0,
  capitalIn: 0,
  dividendsIn: 0,
};

export interface HtTtc {
  ht: number;
  tva: number;
  ttc: number;
}

export interface MonthResult {
  revenue: HtTtc;
  expenses: HtTtc;
  netRemuneration: number;
  /** Collected minus deductible TVA. Negative is a credit: nothing to set aside. */
  tvaPocket: number;
  urssafPocket: number;
  /** URSSAF reserve from the pay alone, before the minimum-contribution floor. */
  urssafFromPay: number;
  /** Extra needed for the year-to-date reserve to reach the year-to-date minimum. */
  urssafFloorTopUp: number;
  /**
   * Ventil's estimate of the contributions this month really owes (pay reserve plus floor top-up), whatever
   * the pocket holds. Equals the pocket unless an imposed échéancier raised it or the month was skipped.
   */
  urssafOwed: number;
  /** Imposed échéancier in force for this month, or null. */
  urssafImposed: ImposedStatus | null;
  /** URSSAF debts being saved for this month, or null. Their part is included in `urssafPocket`. */
  urssafDebt: DebtStatus | null;
  urssafMinYtd: number;
  urssafPriorYtd: number;
  /** HT price of the month's equipment, taken out of the IS deductible expenses. */
  assetsHt: number;
  /** Depreciation of this and earlier months' equipment falling on this month. */
  depreciation: number;
  /** Profit for IS: revenue HT − expenses HT (without equipment) − depreciation − pay − URSSAF + taxed dividends. Can be negative. */
  isBase: number;
  /** Part of the dividends received that counts in the profit: the quote-part under mère-fille, else all. */
  dividendsTaxed: number;
  isReducedPart: number;
  isNormalPart: number;
  isAmount: number;
  cfeProvision: number;
  isCfePocket: number;
  totalPockets: number;
  /** Cash in − cash out − pay − pocket transfers, plus CCA and other movements. */
  spendable: number;
  ccaNet: number;
  /** The URSSAF transfer a skipped month did not make. */
  urssafSkipped: number;
  /** IS (or IR) this month owes but did not set aside (skipIs). */
  isSkipped: number;
  /** Part of `isCfePocket` catching up the IS of earlier skipped months. */
  isCatchUp: number;
  /** IS of skipped months still to catch up after this month, and the last month it is spread to. */
  isBacklog: { left: number; until: { year: number; month: number } } | null;
  otherNet: number;
  /** Year-to-date profit before this month, used for the IS threshold. */
  priorProfitYtd: number;
  urssafDebitPaid: number;
  tvaPaid: number;
  isCfePaid: number;
  ccaIn: number;
  ccaOut: number;
  otherIn: number;
  otherOut: number;
  loanIn: number;
  capitalIn: number;
  dividendsIn: number;
}
