/**
 * Parser for Qonto's "Export complet des données" CSV, run in the browser. Headers depend on the
 * account language and change over time, so columns are matched loosely. The French layout (";",
 * comma decimals, dd-mm-yyyy dates) matches a real export; the English names are unverified.
 */

import { cleanIban } from "./iban";
import { markOwnTransfers, norm, parisDate, type BankTx } from "./transactions";

/** Splits CSV text into rows. Handles quotes, escaped quotes, CRLF and a BOM. */
function parseCsv(text: string, sep?: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const delim =
    sep ?? ([";", ",", "\t"] as const).reduce((best, d) => (count(firstLine, d) > count(firstLine, best) ? d : best), ";" as string);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function count(s: string, ch: string) {
  return s.split(ch).length - 1;
}

/** "1 234,56", "-1234.56", "1,234.56", "−12,00 €" → number, or null. */
export function parseAmount(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  let s = raw.replace(/[\s  €]/g, "").replace(/[−–]/g, "-");
  if (s === "") return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** "03-12-2026 10:22:11", "03/12/2026", "2026-12-03T10:22:11Z" → "2026-12-03", or null. */
export function parseDate(raw: string | undefined, utc = false): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  let y: string,
    mo: string,
    d: string,
    time: string[] | null = null;
  if (m) {
    [y, mo, d] = [m[1], m[2], m[3]];
    time = m[4] ? [m[4], m[5], m[6] ?? "00"] : null;
  } else {
    m = /^(\d{2})[/.-](\d{2})[/.-](\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (!m) return null;
    [d, mo, y] = [m[1], m[2], m[3]];
    time = m[4] ? [m[4], m[5], m[6] ?? "00"] : null;
  }
  // A UTC timestamp near midnight can fall on another day in Paris.
  if (utc && time) return parisDate(`${y}-${mo}-${d}T${time[0]}:${time[1]}:${time[2]}Z`);
  return `${y}-${mo}-${d}`;
}

type Field =
  | "id"
  | "status"
  | "settledLocal"
  | "settledUtc"
  | "opLocal"
  | "opUtc"
  | "date"
  | "counterparty"
  | "counterpartyIban"
  | "account"
  | "accountIban"
  | "method"
  | "category"
  | "subcategory"
  | "reference"
  | "note"
  | "amount"
  | "debit"
  | "credit"
  | "vat"
  | "side";

/** Header patterns per field, in priority order (normalized: lowercase, no accents). */
const HEADERS: Record<Field, RegExp[]> = {
  id: [/^transaction id$/, /^(id|identifiant) de (la )?transaction$/, /^(id|identifiant)$/],
  status: [/^status$/, /^statut$/],
  settledLocal: [/^settlement date \(local\)$/, /^date de (la )?(reglement|valeur|comptabilisation) \(local(e)?\)$/],
  settledUtc: [
    /^settlement date \(utc\)$/,
    /^date de (la )?(reglement|valeur|comptabilisation) \(utc\)$/,
    /^date de (la )?(reglement|valeur|comptabilisation)$/,
  ],
  opLocal: [/^operation date \(local\)$/, /^date de l.operation \(local(e)?\)$/],
  opUtc: [/^operation date \(utc\)$/, /^date de l.operation \(utc\)$/, /^date de l.operation$/],
  date: [/^date$/, /date/],
  counterparty: [/^counterparty name$/, /^nom de la contrepartie$/, /^(?!.*iban).*(counterparty|contrepartie|tiers|beneficiaire)/],
  counterpartyIban: [/^(counterparty iban|iban de la contrepartie)$/],
  account: [/^(account name|nom du compte)$/],
  accountIban: [/^(account iban|iban du compte)$/],
  method: [/^payment method$/, /^(methode|moyen|mode) de paiement$/, /operation type|type d.operation/],
  category: [/^category$/, /^categorie$/, /^(cash ?flow category|categorie de (tresorerie|flux))$/, /^(?!sous|sub).*categor/],
  subcategory: [/^(cash ?flow subcategory|sous-categorie de (tresorerie|flux)|sous-categorie|subcategory)$/],
  reference: [/^reference$/],
  note: [/^note$/, /^notes?$/],
  amount: [
    /^total amount \(incl\. vat\)$/,
    /^montant total \(ttc\)$/,
    /^montant total ttc$/,
    /^montant \(ttc\)$/,
    /^(amount|montant)$/,
    /^(total amount|montant total)/,
  ],
  debit: [/^debit$/, /^debit \(eur\)$/],
  credit: [/^credit$/, /^credit \(eur\)$/],
  vat: [/^total vat amount$/, /^montant (total )?(de la )?tva$/, /^tva$/, /^vat( amount)?$/],
  side: [/^side$/, /^sens$/, /^type$/],
};

export interface CsvImport {
  transactions: BankTx[];
  /** Rows dropped because their date is outside the selected month. */
  outsideMonth: number;
  /** Rows skipped (declined, unreadable amount or date). */
  skipped: number;
  /** Header detected for each field, to show the user what was read. */
  columns: Partial<Record<Field, string>>;
}

export class CsvFormatError extends Error {}

export function parseQontoCsv(text: string, year: number, month: number): CsvImport {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new CsvFormatError("empty");
  const header = rows[0].map((h) => norm(h).trim());
  const col: Partial<Record<Field, number>> = {};
  const used = new Set<number>();
  for (const f of Object.keys(HEADERS) as Field[]) {
    for (const rx of HEADERS[f]) {
      const i = header.findIndex((h, idx) => !used.has(idx) && rx.test(h) && !(f === "amount" && /local/.test(h)));
      if (i >= 0) {
        col[f] = i;
        used.add(i);
        break;
      }
    }
  }
  const hasAmount = col.amount !== undefined || (col.debit !== undefined && col.credit !== undefined);
  const dateCol = col.settledLocal ?? col.opLocal ?? col.settledUtc ?? col.opUtc ?? col.date;
  if (!hasAmount || dateCol === undefined) throw new CsvFormatError("columns");

  // The file's own account IBANs: a transfer to or from one of them is internal.
  const ownIbans = new Set(
    col.accountIban !== undefined
      ? rows
          .slice(1)
          .map((r) => cleanIban(r[col.accountIban!]))
          .filter(Boolean)
      : [],
  );
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  const out: BankTx[] = [];
  let outsideMonth = 0;
  let skipped = 0;
  const get = (r: string[], f: Field) => (col[f] !== undefined ? (r[col[f]!] ?? "").trim() : "");

  rows.slice(1).forEach((r, n) => {
    const status = norm(get(r, "status"));
    if (/declin|refus|rejet|revers|annul/.test(status)) return void skipped++;
    // Settled date first; processing rows have none, fall back to the operation date.
    const candidates: [number | undefined, boolean][] = [
      [col.settledLocal, false],
      [col.opLocal, false],
      [col.settledUtc, true],
      [col.opUtc, true],
      [col.date, false],
    ];
    const hit = candidates.find(([i]) => i !== undefined && (r[i] ?? "").trim() !== "");
    const date = hit ? parseDate(r[hit[0]!], hit[1]) : null;
    let signed: number | null;
    if (col.amount !== undefined) {
      signed = parseAmount(get(r, "amount"));
      const sideText = norm(get(r, "side"));
      if (signed !== null && /debit/.test(sideText) && signed > 0) signed = -signed;
    } else {
      const d = parseAmount(get(r, "debit")) ?? 0;
      const c = parseAmount(get(r, "credit")) ?? 0;
      signed = c - Math.abs(d);
    }
    // Card holds still processing show 0,00: nothing moved, drop them quietly.
    if (signed === 0) return;
    if (!date || signed === null) return void skipped++;
    if (!date.startsWith(prefix)) return void outsideMonth++;
    const vatRaw = get(r, "vat");
    const vat = vatRaw === "" ? null : parseAmount(vatRaw);
    out.push({
      id: get(r, "id") || `csv-${n + 2}`,
      date,
      side: signed > 0 ? "credit" : "debit",
      amount: Math.abs(signed),
      counterparty: get(r, "counterparty") || "—",
      category: [get(r, "category"), get(r, "subcategory")].filter(Boolean).join(" / ") || null,
      method: get(r, "method") || null,
      vatAmount: vat === null ? null : Math.abs(vat),
      note: get(r, "note") || null,
      reference: get(r, "reference") || null,
      account: get(r, "account") || null,
      ownAccount: ownIbans.has(cleanIban(get(r, "counterpartyIban"))) || undefined,
      pending: /process|pending|en cours|attente/.test(status) || undefined,
    });
  });

  // Only name the account when the file mixes several.
  if (new Set(out.map((t) => t.account)).size <= 1) for (const t of out) t.account = null;

  const columns: CsvImport["columns"] = {};
  for (const [f, i] of Object.entries(col)) columns[f as Field] = rows[0][i!];
  return { transactions: markOwnTransfers(out), outsideMonth, skipped, columns };
}
