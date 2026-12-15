/**
 * Bank transaction import. Transactions come from the Qonto API or a Qonto CSV export, both as
 * `BankTx`. This module suggests where each one goes (revenue, expense or excluded), flags the ones
 * worth a look, and totals the choices. The rules are heuristics; the review screen overrides them.
 */

import { toCents, toEuros } from "../money";

export type Side = "credit" | "debit";
export type Assignment = "revenue" | "expense" | "exclude";

/** Why a transaction is suggested as excluded, or what it looks like. */
export type TxKind = "urssaf" | "tax" | "salary" | "internal" | "financing" | "refund" | "normal";

/** Reasons a transaction needs review. */
export type TxFlag =
  "uncategorized" | "missingVat" | "internal" | "urssaf" | "tax" | "salary" | "financing" | "refund" | "pending" | "equipment";

export interface BankTx {
  id: string;
  /** Booking date, YYYY-MM-DD, local (Europe/Paris) time. */
  date: string;
  side: Side;
  /** Absolute amount in euros, TTC (what moved on the account). */
  amount: number;
  counterparty: string;
  /** Category as Qonto names it (cashflow category, legacy category or CSV text). */
  category: string | null;
  /** Qonto operation type (transfer, card, direct_debit, ...) or CSV payment method. */
  method: string | null;
  /** VAT amount in euros when Qonto knows it (from the receipt), else null. */
  vatAmount: number | null;
  note: string | null;
  reference: string | null;
  /** Account name, when several accounts are imported. */
  account: string | null;
  /** True when the counterparty account is one of the company's own accounts. */
  ownAccount?: boolean;
  /** Booked on the main account (not a pocket sub-account). Unset when unknown. */
  mainAccount?: boolean;
  /** Not settled yet (still processing). */
  pending?: boolean;
  /** Receipts (justificatifs) attached in Qonto: attachment id, file name and type. API import only. */
  receipts?: { id: string; name: string; type: string }[];
  /** Marked "justificatif perdu" in Qonto. */
  receiptLost?: boolean;
}

/**
 * A month's imported transactions and the choices made for each, saved with the month so it can be
 * reviewed again line by line later. Applying them gives the month's figures.
 */
export interface MonthLines {
  source: "api" | "csv";
  /** ISO time of the import. */
  importedAt: string;
  txs: BankTx[];
  choices: Record<string, RowChoice>;
  /** Which form fields the import filled (revenue, expenses, categories, urssaf, taxes, remuneration, cca). */
  fill: Record<string, boolean>;
}

export interface Classification {
  suggestion: Assignment;
  kind: TxKind;
  flags: TxFlag[];
}

/** Lowercase, accents removed, for keyword matching. */
export function norm(s: string | null | undefined): string {
  return (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const RX = {
  urssaf: /\burssaf\b|cotisations? (sociales?|tns)|securite sociale independants|\bssi\b/,
  tax: /\bdgfip\b|finances publiques|tresor public|\bimpots?\b|\bsie\b|\bf24\b|\btax(e|es)?\b|\bcfe\b|\btva\b|\bvat\b/,
  salary: /\bsalar(y|ies|ie)\b|\bsalaires?\b|\bpayroll\b|\bpaie\b|remuneration/,
  internal: /treasury|interco|tresorerie|virement interne|internal transfer|own account|compte a compte|epargne|savings/,
  financing:
    /\bplacements?\b|epargne|compte a terme|\bfinanc|\bloans?\b|\bprets?\b|emprunt|capital|apport|compte courant d.associe|pay_later|pay later|subvention|\baides?\b|\bgrants?\b/,
  /** In a reference or note: shareholder current account (CCA), personal contribution, capital. */
  financingRef: /\bapports?\b|\bcca\b|compte courant|restitution|\bcapital\b|\bpret\b|emprunt/,
  refund: /\brefund|rembours/,
  revenueCategory: /\bsales?\b|\bventes?\b|other_income|autres? revenus?|\bincome\b|chiffre d.affaires|encaissement/,
};

/**
 * Shareholder current account movement: a financing row whose reference, note,
 * counterparty or category mentions an apport (not "apport en capital"), CCA or compte courant.
 */
const CCA_RX = /\bapports?\b|\bcca\b|compte courant/;
export function isCca(tx: BankTx): boolean {
  const text = norm(`${tx.reference ?? ""} ${tx.note ?? ""} ${tx.counterparty} ${tx.category ?? ""}`);
  return CCA_RX.test(text) && !/capital/.test(text);
}

/** Money in that reads as a dividend (dividende, distribution de dividendes, dividend). */
function isDividend(tx: BankTx): boolean {
  return /\bdividend(e|es|s)?\b/.test(norm(`${tx.reference ?? ""} ${tx.note ?? ""} ${tx.counterparty} ${tx.category ?? ""}`));
}

/** A tax debit that pays TVA: TVA, VAT, CA3 or CA12 in its category, counterparty, reference or note. */
export function isTvaPayment(tx: BankTx): boolean {
  return /\btva\b|\bvat\b|\bca3\b|\bca12\b/.test(norm(`${tx.category ?? ""} ${tx.counterparty} ${tx.reference ?? ""} ${tx.note ?? ""}`));
}

/** Categories Qonto uses when it could not categorize (legacy enum) or blank. */
const UNCATEGORIZED = /^(|pending|fallback|other|autre|other_expense|other_income|uncategori[sz]ed|non categoris\w*|sans categorie)$/;

export function classify(tx: BankTx): Classification {
  const cat = norm(tx.category).trim();
  const who = norm(`${tx.counterparty} ${tx.reference ?? ""}`);
  const memo = norm(`${tx.reference ?? ""} ${tx.note ?? ""}`);
  const method = norm(tx.method);
  const flags: TxFlag[] = [];
  let kind: TxKind = "normal";

  if (tx.ownAccount || RX.internal.test(cat)) kind = "internal";
  // Before URSSAF: "Apport personnel (AE URSSAF octobre)" is a contribution, not a payment.
  else if (RX.financingRef.test(memo)) kind = "financing";
  // Dividends received from a subsidiary: not revenue and no TVA (see dividendsIn).
  else if (tx.side === "credit" && isDividend(tx)) kind = "financing";
  else if (RX.urssaf.test(who) || RX.urssaf.test(cat)) kind = "urssaf";
  else if (method === "f24" || RX.tax.test(cat) || /\bdgfip\b|finances publiques|tresor public|\bimpots?\b|\bsie\b/.test(who)) kind = "tax";
  else if (RX.salary.test(cat)) kind = "salary";
  else if (/financing|pay_later/.test(method) || RX.financing.test(cat)) kind = "financing";
  else if (RX.refund.test(cat) || /credit.note|avoir/.test(memo)) kind = "refund";
  // Money coming back in an expense category (supplier credit note, chargeback): a refund.
  else if (tx.side === "credit" && !UNCATEGORIZED.test(cat) && !RX.revenueCategory.test(cat)) kind = "refund";

  let suggestion: Assignment;
  switch (kind) {
    case "internal":
    case "urssaf":
    case "tax":
    case "salary":
    case "financing":
      suggestion = "exclude";
      flags.push(kind);
      break;
    case "refund":
      // A refund received lowers expenses; a refund paid lowers revenue.
      suggestion = tx.side === "credit" ? "expense" : "revenue";
      flags.push("refund");
      break;
    default:
      suggestion = tx.side === "credit" ? "revenue" : "expense";
      if (UNCATEGORIZED.test(cat)) flags.push("uncategorized");
      if (tx.side === "debit" && tx.vatAmount === null) flags.push("missingVat");
      // Big purchase: maybe equipment to depreciate (ASSET_THRESHOLD_HT, at the default rate when Qonto has no VAT).
      if (tx.side === "debit" && htOf(tx, defaultVatRate(tx, 0.2)) >= 500) flags.push("equipment");
  }
  if (tx.pending) flags.push("pending");
  return { suggestion, kind, flags };
}

export interface RowChoice {
  assignment: Assignment;
  /** VAT rate assumed when the transaction has no VAT amount. */
  vatRate: number;
  /** Expense debit flagged as equipment to depreciate over this many years (TVA still recovered at once). */
  assetYears?: number;
  /** Expense category (an ExpenseCategory key), for the yearly breakdown. */
  category?: string;
  /** Where an excluded line's money goes in the cash (see CashDest); unset = defaultCash. */
  cash?: CashDest;
  /** PCG account chosen by the user for the line (digits); unset = Ventil's suggestion (see pcg.ts). */
  account?: string;
}

/**
 * Where an excluded line counts: the CCA fields, a bank loan, share capital or dividends received
 * (money in only), "other money in/out" (placement, grant: cash only), or nowhere (pocket transfers,
 * taxes, salaries and URSSAF have their own fields).
 */
export type CashDest = "cca" | "loan" | "capital" | "dividend" | "other" | "none";
/** Destinations that only exist for money in; a debit set to one of them counts as "other". */
const INFLOW_ONLY_DESTS: readonly CashDest[] = ["loan", "capital", "dividend"];
/** Kinds of excluded lines whose destination can be chosen. */
export const CASH_DEST_KINDS: readonly TxKind[] = ["financing", "normal", "refund"];
function defaultCash(tx: BankTx, kind: TxKind | undefined): CashDest {
  if (kind !== "financing") return "none";
  if (isCca(tx)) return "cca";
  if (tx.side === "credit") {
    if (isDividend(tx)) return "dividend";
    const text = norm(`${tx.reference ?? ""} ${tx.note ?? ""} ${tx.counterparty} ${tx.category ?? ""}`);
    if (/capital/.test(text)) return "capital";
    if (/\bprets?\b|emprunt|\bloans?\b/.test(text)) return "loan";
  }
  return "other";
}
export function cashDest(tx: BankTx, choice: RowChoice, kind: TxKind | undefined): CashDest {
  if (!kind || !CASH_DEST_KINDS.includes(kind)) return "none";
  const dest = choice.cash ?? defaultCash(tx, kind);
  return tx.side === "debit" && INFLOW_ONLY_DESTS.includes(dest) ? "other" : dest;
}

/**
 * VAT rate assumed for a transaction Qonto has no VAT amount for ("TVA non détectée", blank column).
 * Money out follows Qonto: no VAT, so 0 % and no deductible TVA is invented. Money in keeps the
 * settings rate so collected TVA is not missed. The review screen can change it per line.
 */
export function defaultVatRate(tx: BankTx, settingsRate: number): number {
  return tx.side === "debit" ? 0 : settingsRate;
}

/** VAT in cents for one transaction: Qonto's amount, else derived from the assumed rate. */
export function vatCents(tx: BankTx, rate: number): number {
  if (tx.vatAmount !== null) return toCents(Math.abs(tx.vatAmount));
  const ttc = toCents(tx.amount);
  return ttc - Math.round(ttc / (1 + rate));
}

export interface Bucket {
  ttc: number;
  ht: number;
  vat: number;
  count: number;
}

export interface ImportTotals {
  revenue: Bucket;
  expenses: Bucket;
  /** URSSAF debits in the month (excluded from expenses), to fill "URSSAF debit paid". */
  urssafPaid: number;
  urssafCount: number;
  /** Tax debits that mention TVA (CA3/CA12, acompte), to fill "TVA paid". */
  tvaPaid: number;
  tvaCount: number;
  /** Other tax debits (IS acompte/solde, CFE), to fill "IS/CFE paid". */
  isCfePaid: number;
  isCfeCount: number;
  /** Salary-looking debits in the month, a hint for the net remuneration. */
  salaryPaid: number;
  salaryCount: number;
  /** Excluded CCA credits (apports) and debits (repayments), for the CCA fields. */
  ccaIn: number;
  ccaOut: number;
  ccaCount: number;
  /** Excluded lines set as other cash movements (placement, grant, repayments), for "other money in/out". */
  otherIn: number;
  otherOut: number;
  /** Money in from a bank loan, share capital and dividends received (counted in otherCount). */
  loanIn: number;
  capitalIn: number;
  dividendsIn: number;
  otherCount: number;
  /**
   * Net money the main account really sent to the pockets (transfers back count negative), plus taxes
   * and URSSAF paid straight from it. Null when the import can't tell the main account apart.
   */
  mainToPockets: number | null;
  mainToPocketsCount: number;
  /** URSSAF and tax debits paid straight from the main account (not from a pocket). Null when the main account is unknown. */
  paidFromMain: { tva: number; urssaf: number; isCfe: number } | null;
  /** Expense debits flagged as equipment: HT price and depreciation period. Part of `expenses`. */
  assets: { label: string; amountHt: number; years: number }[];
  /** Expenses HT per category (refunds subtract from theirs). Rows without a category count as "other". */
  categories: Record<string, number>;
}

/** HT amount of a transaction in euros, with Qonto's VAT or the assumed rate. */
export function htOf(tx: BankTx, rate: number): number {
  return toEuros(toCents(tx.amount) - vatCents(tx, rate));
}

const emptyBucket = (): Bucket => ({ ttc: 0, ht: 0, vat: 0, count: 0 });

/**
 * Which lines were booked on the main account: Qonto says so for the API import; a file with a single
 * account is that account; otherwise a name like "principal" or "main". Null when unknown.
 */
export function mainAccountTest(txs: BankTx[]): ((tx: BankTx) => boolean) | null {
  if (txs.some((t) => t.mainAccount !== undefined)) return (t) => !!t.mainAccount;
  const names = new Set(txs.map((t) => t.account));
  if (names.size <= 1 && (names.has(null) || names.size === 0)) return () => true;
  const main = [...names].find((n) => n && /principal|\bmain\b|courant/i.test(norm(n)));
  return main ? (t) => t.account === main : null;
}

/**
 * Totals of the user's choices, in euros. Signs: a credit adds to revenue and a debit
 * adds to expenses; the opposite direction (refunds) subtracts.
 */
export function totals(txs: BankTx[], choices: Record<string, RowChoice>, classes: Record<string, Classification>): ImportTotals {
  const c = {
    rev: emptyBucket(),
    exp: emptyBucket(),
    urssaf: 0,
    urssafN: 0,
    tva: 0,
    tvaN: 0,
    isCfe: 0,
    isCfeN: 0,
    salary: 0,
    salaryN: 0,
    ccaIn: 0,
    ccaOut: 0,
    ccaN: 0,
    otherIn: 0,
    otherOut: 0,
    loanIn: 0,
    capitalIn: 0,
    dividendsIn: 0,
    otherN: 0,
    moves: 0,
    movesN: 0,
    mainTva: 0,
    mainUrssaf: 0,
    mainIsCfe: 0,
  };
  const mainOf = mainAccountTest(txs);
  const assets: ImportTotals["assets"] = [];
  const cats: Record<string, number> = {};
  for (const tx of txs) {
    const choice = choices[tx.id];
    if (!choice) continue;
    const ttc = toCents(tx.amount);
    const vat = vatCents(tx, choice.vatRate);
    if (choice.assignment === "exclude") {
      const kind = classes[tx.id]?.kind;
      if (tx.side === "debit" && kind === "urssaf") {
        c.urssaf += ttc;
        c.urssafN++;
      }
      if (tx.side === "debit" && kind === "tax") {
        if (isTvaPayment(tx)) {
          c.tva += ttc;
          c.tvaN++;
        } else {
          c.isCfe += ttc;
          c.isCfeN++;
        }
      }
      if (tx.side === "debit" && kind === "salary") {
        c.salary += ttc;
        c.salaryN++;
      }
      // The main account's own view: transfers to and from the pockets, and taxes it paid itself.
      if (mainOf && mainOf(tx)) {
        let moved: number | null = null;
        if (kind === "internal") moved = tx.side === "debit" ? ttc : -ttc;
        else if ((kind === "tax" || kind === "urssaf") && tx.side === "debit") {
          moved = ttc;
          if (kind === "urssaf") c.mainUrssaf += ttc;
          else if (isTvaPayment(tx)) c.mainTva += ttc;
          else c.mainIsCfe += ttc;
        }
        if (moved !== null) {
          c.moves += moved;
          c.movesN++;
        }
      }
      const dest = cashDest(tx, choice, kind);
      if (dest === "cca") {
        if (tx.side === "credit") c.ccaIn += ttc;
        else c.ccaOut += ttc;
        c.ccaN++;
      } else if (dest === "other") {
        if (tx.side === "credit") c.otherIn += ttc;
        else c.otherOut += ttc;
        c.otherN++;
      } else if (dest === "loan" || dest === "capital" || dest === "dividend") {
        c[dest === "loan" ? "loanIn" : dest === "capital" ? "capitalIn" : "dividendsIn"] += ttc;
        c.otherN++;
      }
      continue;
    }
    const b = choice.assignment === "revenue" ? c.rev : c.exp;
    const sign = (choice.assignment === "revenue") === (tx.side === "credit") ? 1 : -1;
    b.ttc += sign * ttc;
    b.vat += sign * vat;
    b.ht += sign * (ttc - vat);
    b.count++;
    if (choice.assignment === "expense") {
      const k = choice.category?.trim() || "other";
      cats[k] = (cats[k] ?? 0) + sign * (ttc - vat);
    }
    if (choice.assignment === "expense" && tx.side === "debit" && choice.assetYears) {
      assets.push({ label: tx.counterparty.slice(0, 120), amountHt: (ttc - vat) / 100, years: choice.assetYears });
    }
  }
  const eur = (b: Bucket): Bucket => ({ ttc: b.ttc / 100, ht: b.ht / 100, vat: b.vat / 100, count: b.count });
  return {
    revenue: eur(c.rev),
    expenses: eur(c.exp),
    urssafPaid: c.urssaf / 100,
    urssafCount: c.urssafN,
    tvaPaid: c.tva / 100,
    tvaCount: c.tvaN,
    isCfePaid: c.isCfe / 100,
    isCfeCount: c.isCfeN,
    salaryPaid: c.salary / 100,
    salaryCount: c.salaryN,
    ccaIn: c.ccaIn / 100,
    ccaOut: c.ccaOut / 100,
    ccaCount: c.ccaN,
    otherIn: c.otherIn / 100,
    otherOut: c.otherOut / 100,
    loanIn: c.loanIn / 100,
    capitalIn: c.capitalIn / 100,
    dividendsIn: c.dividendsIn / 100,
    otherCount: c.otherN,
    mainToPockets: mainOf ? c.moves / 100 : null,
    mainToPocketsCount: c.movesN,
    paidFromMain: mainOf ? { tva: c.mainTva / 100, urssaf: c.mainUrssaf / 100, isCfe: c.mainIsCfe / 100 } : null,
    assets,
    categories: Object.fromEntries(
      Object.entries(cats)
        .filter(([, v]) => v !== 0)
        .map(([k, v]) => [k, v / 100]),
    ),
  };
}

export interface ApplyValues {
  amount: number;
  basis: "TTC" | "HT";
  /** Effective VAT rate when it differs from the settings rate (mixed rates), else undefined. */
  tvaRate?: number;
}

/**
 * How to put a bucket into the calculator. When the bucket's VAT matches the settings
 * rate (within a cent per transaction), keep it simple: the TTC total. Otherwise give
 * the HT total and the effective rate (VAT / HT), so Ventil's TVA equals the real VAT.
 */
export function toApply(b: Bucket, settingsRate: number): ApplyValues {
  if (b.ttc <= 0 || b.ht <= 0) return { amount: Math.max(0, b.ttc), basis: "TTC" };
  const htCents = Math.round((b.ttc * 100) / (1 + settingsRate));
  const expectedVat = toCents(b.ttc) - htCents;
  if (Math.abs(expectedVat - toCents(b.vat)) <= Math.max(1, b.count)) return { amount: b.ttc, basis: "TTC" };
  const rate = Math.round((b.vat / b.ht) * 1e6) / 1e6;
  return { amount: b.ht, basis: "HT", tvaRate: Math.max(0, Math.min(1, rate)) };
}

/** YYYY-MM-DD of an instant in Europe/Paris. */
export function parisDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(iso),
  );
}

/**
 * What the main account paid itself among the taxes and URSSAF a saved import filled, from its lines.
 * For months imported before the import kept it. Undefined when nothing, or the main account is unknown.
 */
export function paidFromMainOfLines(lines: MonthLines): { tva?: number; urssaf?: number; isCfe?: number } | undefined {
  const classes = Object.fromEntries(lines.txs.map((tx) => [tx.id, classify(tx)]));
  const p = totals(lines.txs, lines.choices, classes).paidFromMain;
  if (!p) return undefined;
  const out = {
    ...(lines.fill.taxes !== false && p.tva > 0 ? { tva: p.tva } : {}),
    ...(lines.fill.taxes !== false && p.isCfe > 0 ? { isCfe: p.isCfe } : {}),
    ...(lines.fill.urssaf !== false && p.urssaf > 0 ? { urssaf: p.urssaf } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

/**
 * Transfers between the user's own accounts that the bank did not flag: a line whose counterparty is the
 * name of another imported account (a pocket named "URSSAF" or "TVA"), matched by a line of the same
 * amount the other way on that account within three days. Both lines become `ownAccount`, so a transfer
 * to the URSSAF pocket is not read as a URSSAF payment. Lines without such a match are left alone.
 */
export function markOwnTransfers(txs: BankTx[]): BankTx[] {
  const accounts = new Map<string, string>();
  for (const t of txs) if (t.account) accounts.set(norm(t.account).trim(), t.account);
  if (accounts.size < 2) return txs;
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  const own = new Set<string>();
  for (const a of txs) {
    if (a.ownAccount || own.has(a.id) || !a.account) continue;
    const other = accounts.get(norm(a.counterparty).trim());
    if (!other || other === a.account) continue;
    const b = txs.find(
      (x) =>
        x.account === other &&
        x.side !== a.side &&
        !own.has(x.id) &&
        toCents(x.amount) === toCents(a.amount) &&
        Math.abs(day(x.date) - day(a.date)) <= 3,
    );
    if (!b) continue;
    own.add(a.id);
    own.add(b.id);
  }
  return own.size ? txs.map((t) => (own.has(t.id) ? { ...t, ownAccount: true } : t)) : txs;
}
