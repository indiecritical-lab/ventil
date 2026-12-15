import { cleanCategories } from "./categories";
import { LEGAL_FORMS } from "./legal-forms";
import { ASSET_YEAR_OPTIONS, MOTHER_DAUGHTER_RATES, TVA_RATES, type FixedAsset, type MonthInput, type Settings } from "./pockets";
import { round2 } from "./money";

/** Request-body validation for the API routes. Returns an error message or the parsed value. */

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const MAX = 1e9;

export function parseSettingsPatch(body: unknown): Partial<Settings> | string {
  if (!body || typeof body !== "object") return "Invalid body";
  const b = body as Record<string, unknown>;
  const out: Partial<Settings> = {};
  const rate = (k: "urssafRate" | "isReducedRate" | "isNormalRate" | "tmi") => {
    if (b[k] === undefined) return null;
    if (!isNum(b[k]) || b[k] < 0 || b[k] > 1) return `${k} must be between 0 and 1`;
    out[k] = b[k];
    return null;
  };
  if (b.tvaRate !== undefined) {
    if (!isNum(b.tvaRate) || !(TVA_RATES as readonly number[]).includes(b.tvaRate)) return "tvaRate must be one of 0.2, 0.1, 0.055, 0";
    out.tvaRate = b.tvaRate;
  }
  for (const k of ["urssafRate", "isReducedRate", "isNormalRate", "tmi"] as const) {
    const err = rate(k);
    if (err) return err;
  }
  for (const k of ["isReducedThreshold", "cfeMonthly", "ccaOpening", "urssafMinAnnual", "capitalSocial"] as const) {
    if (b[k] === undefined) continue;
    if (!isNum(b[k]) || b[k] < 0 || b[k] > MAX) return `${k} must be a positive amount`;
    out[k] = b[k];
  }
  for (const k of ["pocketOpening", "pocketAccounts"] as const) {
    if (b[k] === undefined) continue;
    const o = b[k] as Record<string, unknown>;
    if (!o || typeof o !== "object" || Array.isArray(o)) return `${k} must be an object`;
    const part: Record<string, number | string> = {};
    for (const p of k === "pocketAccounts" ? ["tva", "urssaf", "isCfe", "main"] : ["tva", "urssaf", "isCfe"]) {
      if (o[p] === undefined) continue;
      if (k === "pocketOpening") {
        // A pocket can start negative (e.g. a TVA credit already used), so allow any sign.
        if (!isNum(o[p]) || Math.abs(o[p] as number) > MAX) return `${k}.${p} must be an amount`;
        part[p] = round2(o[p] as number);
      } else {
        if (typeof o[p] !== "string" || (o[p] as string).length > 100) return `${k}.${p} must be text`;
        part[p] = o[p] as string;
      }
    }
    (out as Record<string, unknown>)[k] = part;
  }
  if (b.pocketShare !== undefined) {
    const o = b.pocketShare as Record<string, unknown>;
    const P = ["tva", "urssaf", "isCfe"];
    if (!o || typeof o !== "object" || Array.isArray(o)) return "pocketShare must be an object";
    const share: Record<string, string> = {};
    for (const p of P) {
      const v = o[p] ?? p;
      if (typeof v !== "string" || !P.includes(v)) return `pocketShare.${p} must be tva, urssaf or isCfe`;
      share[p] = v;
    }
    // A holder holds itself: no chains.
    for (const p of P)
      if (share[share[p]] !== share[p]) return "pocketShare: a pocket can only share the sub-account of a pocket that keeps its own";
    out.pocketShare = share as Settings["pocketShare"];
  }
  if (b.urssafImposed !== undefined) {
    const o = b.urssafImposed as Record<string, unknown>;
    if (!o || typeof o !== "object" || Array.isArray(o)) return "urssafImposed must be an object";
    const y = o.year;
    if (!Number.isInteger(y) || (y !== 0 && ((y as number) < 2000 || (y as number) > 2100)))
      return "urssafImposed.year must be a year or 0";
    if (!Array.isArray(o.debits) || o.debits.length > 12) return "urssafImposed.debits must be a list of up to 12 debits";
    const debits: { month: number; amount: number }[] = [];
    for (const d of o.debits as Record<string, unknown>[]) {
      if (!d || typeof d !== "object" || !Number.isInteger(d.month) || (d.month as number) < 1 || (d.month as number) > 12)
        return "urssafImposed.debits[].month must be 1 to 12";
      if (!isNum(d.amount) || d.amount < 0 || d.amount > MAX) return "urssafImposed.debits[].amount must be a positive amount";
      if (debits.some((x) => x.month === d.month)) return "urssafImposed.debits: one debit per month";
      debits.push({ month: d.month as number, amount: round2(d.amount) });
    }
    if (o.from !== undefined && (typeof o.from !== "string" || (o.from !== "" && !/^20\d\d-(0[1-9]|1[0-2])$/.test(o.from))))
      return "urssafImposed.from must be YYYY-MM";
    out.urssafImposed = {
      year: y as number,
      debits: debits.sort((a, b) => a.month - b.month),
      ...(o.from ? { from: o.from as string } : {}),
    };
  }
  if (b.urssafDebts !== undefined) {
    if (!Array.isArray(b.urssafDebts) || b.urssafDebts.length > 20) return "urssafDebts must be a list of up to 20 debts";
    const debts: Settings["urssafDebts"] = [];
    for (const d of b.urssafDebts as Record<string, unknown>[]) {
      if (!d || typeof d !== "object") return "urssafDebts[] must be objects";
      if (typeof d.label !== "string" || d.label.length > 100) return "urssafDebts[].label must be text";
      if (!isNum(d.amount) || d.amount < 0 || d.amount > MAX) return "urssafDebts[].amount must be a positive amount";
      if (typeof d.due !== "string" || !/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d.due))
        return "urssafDebts[].due must be YYYY-MM-DD";
      if (!Number.isInteger(d.saveMonths) || (d.saveMonths as number) < 1 || (d.saveMonths as number) > 36)
        return "urssafDebts[].saveMonths must be 1 to 36";
      debts.push({ label: d.label, amount: round2(d.amount), due: d.due, saveMonths: d.saveMonths as number });
    }
    out.urssafDebts = debts;
  }
  if (b.mainOpening !== undefined) {
    const o = b.mainOpening as Record<string, unknown>;
    if (!o || typeof o !== "object" || Array.isArray(o)) return "mainOpening must be an object";
    if (!isNum(o.amount) || Math.abs(o.amount) > MAX) return "mainOpening.amount must be an amount";
    if (typeof o.month !== "string" || (o.month !== "" && !/^20\d\d-(0[1-9]|1[0-2])$/.test(o.month)))
      return "mainOpening.month must be YYYY-MM";
    out.mainOpening = { amount: round2(o.amount), month: o.month };
  }
  const oneOf = <K extends "urssafSchedule" | "tvaFiling" | "legalForm" | "taxRegime">(k: K, values: readonly Settings[K][]) => {
    if (b[k] === undefined) return null;
    if (!values.includes(b[k] as Settings[K])) return `${k} must be one of ${values.join(", ")}`;
    out[k] = b[k] as Settings[K];
    return null;
  };
  const e1 =
    oneOf("urssafSchedule", ["monthly5", "monthly20", "quarterly", "dsn15", "dsnQuarterly"]) ??
    oneOf("tvaFiling", ["monthly", "quarterly"]) ??
    oneOf("legalForm", LEGAL_FORMS) ??
    oneOf("taxRegime", ["IS", "IR"]);
  if (e1) return e1;
  if (b.tvaSimplified !== undefined) {
    if (typeof b.tvaSimplified !== "boolean") return "tvaSimplified must be a boolean";
    out.tvaSimplified = b.tvaSimplified;
  }
  if (b.firstExerciseEnd !== undefined) {
    const v = b.firstExerciseEnd as number;
    if (!Number.isInteger(v) || (v !== 0 && (v < 2000 || v > 2100))) return "firstExerciseEnd must be a year or 0";
    out.firstExerciseEnd = v;
  }
  if (b.tvaDueDay !== undefined) {
    if (!Number.isInteger(b.tvaDueDay) || (b.tvaDueDay as number) < 1 || (b.tvaDueDay as number) > 28)
      return "tvaDueDay must be a day from 1 to 28";
    out.tvaDueDay = b.tvaDueDay as number;
  }
  if (b.businessStart !== undefined) {
    if (
      typeof b.businessStart !== "string" ||
      (b.businessStart !== "" && !/^(19|20)\d\d-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/.test(b.businessStart))
    )
      return "businessStart must be YYYY-MM-DD";
    out.businessStart = b.businessStart;
  }
  if (b.fecAccountLength !== undefined) {
    const v = b.fecAccountLength;
    if (!Number.isInteger(v) || (v !== 0 && ((v as number) < 4 || (v as number) > 12))) return "fecAccountLength must be 0 or 4 to 12";
    out.fecAccountLength = v as number;
  }
  if (b.healthConfirmed !== undefined) {
    const v = b.healthConfirmed;
    if (!Array.isArray(v) || v.length > 20 || !v.every((x) => typeof x === "string" && x.length <= 40))
      return "healthConfirmed must be a list of names";
    out.healthConfirmed = Array.from(new Set(v as string[]));
  }
  if (b.cfeExempt !== undefined) {
    if (typeof b.cfeExempt !== "boolean") return "cfeExempt must be a boolean";
    out.cfeExempt = b.cfeExempt;
  }
  if (b.urssafSmooth !== undefined) {
    if (typeof b.urssafSmooth !== "boolean") return "urssafSmooth must be a boolean";
    out.urssafSmooth = b.urssafSmooth;
  }
  if (b.motherDaughter !== undefined) {
    if (typeof b.motherDaughter !== "boolean") return "motherDaughter must be a boolean";
    out.motherDaughter = b.motherDaughter;
  }
  if (b.motherDaughterRate !== undefined) {
    if (!(MOTHER_DAUGHTER_RATES as readonly unknown[]).includes(b.motherDaughterRate)) return "motherDaughterRate must be 0.05 or 0.01";
    out.motherDaughterRate = b.motherDaughterRate as number;
  }
  return out;
}

export function parseMonthInput(body: unknown): { input: MonthInput; note: string | null } | string {
  if (!body || typeof body !== "object") return "Invalid body";
  const b = body as Record<string, unknown>;
  const { year, month } = b;
  if (!Number.isInteger(year) || (year as number) < 2000 || (year as number) > 2100) return "Invalid year";
  if (!Number.isInteger(month) || (month as number) < 1 || (month as number) > 12) return "Invalid month";
  for (const k of ["revenue", "expenses", "netRemuneration"]) {
    if (!isNum(b[k]) || b[k] < 0 || b[k] > MAX) return `${k} must be a positive amount`;
  }
  for (const k of ["revenueBasis", "expensesBasis"]) {
    if (b[k] !== "TTC" && b[k] !== "HT") return `${k} must be TTC or HT`;
  }
  const debit = b.urssafDebitPaid ?? 0;
  if (!isNum(debit) || debit < 0 || debit > MAX) return "urssafDebitPaid must be a positive amount";
  for (const k of ["ccaIn", "ccaOut", "otherIn", "otherOut", "loanIn", "capitalIn", "dividendsIn", "tvaPaid", "isCfePaid"]) {
    const v = b[k] ?? 0;
    if (!isNum(v) || v < 0 || v > MAX) return `${k} must be a positive amount`;
  }
  if (b.skipUrssaf !== undefined && b.skipUrssaf !== null && typeof b.skipUrssaf !== "boolean") return "skipUrssaf must be true or false";
  if (b.skipIs !== undefined && b.skipIs !== null && typeof b.skipIs !== "boolean") return "skipIs must be true or false";
  const moves = b.mainToPockets ?? null;
  if (moves !== null && (!isNum(moves) || Math.abs(moves) > MAX)) return "mainToPockets must be an amount";
  const fromMain: Record<string, number> = {};
  if (b.paidFromMain !== undefined && b.paidFromMain !== null) {
    if (typeof b.paidFromMain !== "object" || Array.isArray(b.paidFromMain)) return "paidFromMain must be an object";
    for (const [k, v] of Object.entries(b.paidFromMain as Record<string, unknown>)) {
      if (k !== "tva" && k !== "urssaf" && k !== "isCfe") return "paidFromMain keys are tva, urssaf and isCfe";
      if (!isNum(v) || v < 0 || v > MAX) return "paidFromMain must hold positive amounts";
      if (v > 0) fromMain[k] = round2(v);
    }
  }
  const expRate = b.expensesTvaRate ?? null;
  if (expRate !== null && (!isNum(expRate) || expRate < 0 || expRate > 1)) return "expensesTvaRate must be between 0 and 1";
  const assets: FixedAsset[] = [];
  if (b.assets !== undefined && b.assets !== null) {
    if (!Array.isArray(b.assets) || b.assets.length > 50) return "assets must be a list";
    for (const a of b.assets as Record<string, unknown>[]) {
      if (!a || typeof a !== "object") return "Invalid asset";
      if (!isNum(a.amountHt) || a.amountHt <= 0 || a.amountHt > MAX) return "asset amountHt must be a positive amount";
      if (!Number.isInteger(a.years) || !(ASSET_YEAR_OPTIONS as readonly number[]).includes(a.years as number))
        return "asset years must be 1 to 10";
      const label = typeof a.label === "string" ? a.label.trim().slice(0, 120) : "";
      assets.push({ label, amountHt: round2(a.amountHt as number), years: a.years as number });
    }
  }
  if (b.categories !== undefined && b.categories !== null && (typeof b.categories !== "object" || Array.isArray(b.categories)))
    return "categories must be an object";
  const categories = cleanCategories(b.categories as Record<string, unknown> | null);
  if (b.note !== undefined && b.note !== null && (typeof b.note !== "string" || b.note.length > 500))
    return "note must be text (max 500 chars)";
  return {
    input: {
      year: year as number,
      month: month as number,
      revenue: b.revenue as number,
      revenueBasis: b.revenueBasis as "TTC" | "HT",
      expenses: b.expenses as number,
      expensesBasis: b.expensesBasis as "TTC" | "HT",
      ...(expRate !== null ? { expensesTvaRate: expRate as number } : {}),
      netRemuneration: b.netRemuneration as number,
      urssafDebitPaid: debit,
      tvaPaid: (b.tvaPaid ?? 0) as number,
      isCfePaid: (b.isCfePaid ?? 0) as number,
      ccaIn: (b.ccaIn ?? 0) as number,
      ccaOut: (b.ccaOut ?? 0) as number,
      otherIn: (b.otherIn ?? 0) as number,
      otherOut: (b.otherOut ?? 0) as number,
      loanIn: (b.loanIn ?? 0) as number,
      capitalIn: (b.capitalIn ?? 0) as number,
      dividendsIn: (b.dividendsIn ?? 0) as number,
      ...(moves !== null ? { mainToPockets: round2(moves as number) } : {}),
      ...(Object.keys(fromMain).length ? { paidFromMain: fromMain } : {}),
      ...(b.skipUrssaf === true ? { skipUrssaf: true } : {}),
      ...(b.skipIs === true ? { skipIs: true } : {}),
      ...(assets.length ? { assets } : {}),
      ...(categories ? { categories } : {}),
    },
    note: typeof b.note === "string" && b.note.trim() ? b.note.trim() : null,
  };
}

const DATE_RX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Invoice body: client, amountTtc and dueOn required; number, issuedOn, paidOn and note optional. */
export function parseInvoice(body: unknown): import("./server/invoices").InvoiceInput | string {
  if (!body || typeof body !== "object") return "Invalid body";
  const b = body as Record<string, unknown>;
  const client = typeof b.client === "string" ? b.client.trim() : "";
  if (!client || client.length > 120) return "client is required (max 120 chars)";
  if (!isNum(b.amountTtc) || b.amountTtc <= 0 || b.amountTtc > MAX) return "amountTtc must be a positive amount";
  if (typeof b.dueOn !== "string" || !DATE_RX.test(b.dueOn)) return "dueOn must be a date (YYYY-MM-DD)";
  for (const k of ["issuedOn", "paidOn"]) {
    const v = b[k];
    if (v !== undefined && v !== null && v !== "" && (typeof v !== "string" || !DATE_RX.test(v))) return `${k} must be a date (YYYY-MM-DD)`;
  }
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  return {
    client,
    number: text(b.number, 60),
    amountTtc: b.amountTtc,
    issuedOn: (b.issuedOn as string) || null,
    dueOn: b.dueOn,
    paidOn: (b.paidOn as string) || null,
    note: text(b.note, 500),
  };
}

/** Imported bank lines sent with a month: undefined keeps the saved ones, null drops them. Only the shape and size are checked. */
export function parseLines(v: unknown): import("./bank/transactions").MonthLines | null | undefined | string {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "object" || Array.isArray(v)) return "lines must be an object";
  const l = v as Record<string, unknown>;
  if (l.source !== "api" && l.source !== "csv") return "lines.source must be api or csv";
  if (!Array.isArray(l.txs) || l.txs.length > 3000) return "lines.txs must be a list (max 3000)";
  for (const tx of l.txs as Record<string, unknown>[]) {
    if (!tx || typeof tx !== "object" || typeof tx.id !== "string" || (tx.side !== "credit" && tx.side !== "debit") || !isNum(tx.amount))
      return "Invalid line";
  }
  if (!l.choices || typeof l.choices !== "object" || Array.isArray(l.choices)) return "lines.choices must be an object";
  if (!l.fill || typeof l.fill !== "object" || Array.isArray(l.fill)) return "lines.fill must be an object";
  if (JSON.stringify(v).length > 3_000_000) return "lines are too large";
  return {
    source: l.source,
    importedAt: typeof l.importedAt === "string" ? l.importedAt.slice(0, 40) : new Date().toISOString(),
    txs: l.txs as import("./bank/transactions").BankTx[],
    choices: l.choices as import("./bank/transactions").MonthLines["choices"],
    fill: l.fill as Record<string, boolean>,
  };
}
