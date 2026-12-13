/**
 * Journal entries built from the imported bank lines, and the FEC file (Fichier des écritures
 * comptables, article A. 47 A-1 du livre des procédures fiscales) made from them.
 *
 * What this is: a bank journal. Each imported line of a saved month becomes one balanced entry
 * (bank 512 on one side, the line's PCG account and its TVA on the other), dated on the day it moved
 * on the account. It is cash based: no invoices booked when issued, no payroll, no depreciation,
 * no opening entries and no closing. It helps the accountant import the year; it is not the
 * company's full set of books, and it is not a FEC to hand to the tax office as is.
 *
 * Format (A. 47 A-1): the 18 fields below in this order, the field names on the first line, "|" as
 * separator, CRLF between records, dates AAAAMMJJ, amounts with a comma and no thousands separator,
 * ISO 8859-15 text (allowed by the rule, and the "ANSI" file Sage asks for to keep accents). File
 * name: SIREN + "FEC" + closing date of the exercise (AAAAMMJJ). Entries are numbered through the
 * whole exercise, so a month's file keeps the numbers it has in the year's file.
 */
import { classify, mainAccountTest, type BankTx, type MonthLines } from "../bank/transactions";
import { BANK, accountLabel, lineEntry } from "../pcg";
import type { LegalForm } from "../legal-forms";

export const FEC_FIELDS = [
  "JournalCode",
  "JournalLib",
  "EcritureNum",
  "EcritureDate",
  "CompteNum",
  "CompteLib",
  "CompAuxNum",
  "CompAuxLib",
  "PieceRef",
  "PieceDate",
  "EcritureLib",
  "Debit",
  "Credit",
  "EcritureLet",
  "DateLet",
  "ValidDate",
  "Montantdevise",
  "Idevise",
] as const;

export const JOURNAL = { code: "BQ", label: "Banque" };

export interface SavedMonth {
  year: number;
  month: number;
  lines: MonthLines | null;
}

/** One row of the journal (one side of an entry). Amounts in cents. */
export interface LedgerRow {
  /** Entry number, BQ000001..., the same on every row of an entry. Also its PieceRef. */
  num: string;
  /** Saved month of the line (YYYY-MM). */
  ym: string;
  date: string;
  account: string;
  accountLabel: string;
  piece: string;
  label: string;
  debit: number;
  credit: number;
}

export interface LedgerEntry {
  num: string;
  txId: string;
  ym: string;
  date: string;
  account: string;
  label: string;
  amount: number;
}

export interface Ledger {
  rows: LedgerRow[];
  entries: number;
  /** Saved months of the period without imported lines (typed by hand): not in the journal. */
  monthsWithoutLines: { year: number; month: number }[];
  /** One item per entry: number, bank line, month, date, the line's own account, label and signed amount (cents). */
  entryList: LedgerEntry[];
  /** Totals per account, by account number. Cents. */
  balance: { account: string; label: string; debit: number; credit: number }[];
}

/** Text for one FEC field: no separator, tab or line break inside, spaces collapsed. */
function fecText(s: string | null | undefined, max = 200): string {
  return (s ?? "")
    .replace(/[|\t\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * Bank account per Qonto account: a single account is 512; with several, the main one is 5121 and the
 * others 5122, 5123... by name.
 */
function bankAccounts(months: SavedMonth[]): (tx: BankTx, isMain: boolean) => { num: string; label: string } {
  const names = new Set<string>();
  for (const m of months) for (const tx of m.lines?.txs ?? []) if (tx.account) names.add(tx.account);
  if (names.size <= 1) return () => ({ num: BANK, label: accountLabel(BANK) });
  const mainNames = new Set<string>();
  for (const m of months) {
    const isMain = m.lines ? mainAccountTest(m.lines.txs) : null;
    for (const tx of m.lines?.txs ?? []) if (tx.account && isMain?.(tx)) mainNames.add(tx.account);
  }
  const others = [...names].filter((n) => !mainNames.has(n)).sort((a, b) => a.localeCompare(b));
  const num = (name: string | null, isMain: boolean) => {
    if (isMain || !name || mainNames.has(name)) return "5121";
    return `512${Math.min(9, others.indexOf(name) + 2)}`;
  };
  return (tx, isMain) => ({ num: num(tx.account, isMain), label: `Banque${tx.account ? ` - ${fecText(tx.account, 60)}` : ""}` });
}

/** The journal of the saved months' imported lines, in date order, numbered from 1. */
export function buildLedger(months: SavedMonth[], legalForm: LegalForm): Ledger {
  const bankOf = bankAccounts(months);
  const items: { tx: BankTx; month: SavedMonth; isMain: boolean }[] = [];
  for (const m of months) {
    if (!m.lines) continue;
    const isMain = mainAccountTest(m.lines.txs);
    for (const tx of m.lines.txs) if (m.lines.choices[tx.id]) items.push({ tx, month: m, isMain: isMain ? isMain(tx) : true });
  }
  items.sort(
    (a, b) => a.tx.date.localeCompare(b.tx.date) || a.tx.counterparty.localeCompare(b.tx.counterparty) || a.tx.id.localeCompare(b.tx.id),
  );

  const rows: LedgerRow[] = [];
  const entryList: LedgerEntry[] = [];
  const bankLabels = new Map<string, string>();
  let n = 0;
  for (const { tx, month, isMain } of items) {
    const choice = month.lines!.choices[tx.id];
    const bank = bankOf(tx, isMain);
    bankLabels.set(bank.num, bank.label);
    const lines = lineEntry(tx, choice, classify(tx).kind, legalForm, bank.num);
    if (!lines.length) continue;
    const num = `${JOURNAL.code}${String(++n).padStart(6, "0")}`;
    const ym = `${month.year}-${String(month.month).padStart(2, "0")}`;
    // The bank's own reference goes in the label; the piece reference is the entry number, which also
    // names the entry's receipt files in the monthly ZIP (pieces_jointes/BQ000012.pdf).
    const label = fecText([tx.counterparty, tx.note, tx.reference].filter(Boolean).join(" - "), 120) || "Opération bancaire";
    entryList.push({
      num,
      txId: tx.id,
      ym,
      date: tx.date,
      account: lines[1]?.account ?? "",
      label,
      amount: tx.side === "credit" ? lines[0].debit : -lines[0].credit,
    });
    for (const l of lines) {
      rows.push({
        num,
        ym,
        date: tx.date,
        account: l.account,
        accountLabel: bankLabels.get(l.account) ?? accountLabel(l.account),
        piece: num,
        label,
        debit: l.debit,
        credit: l.credit,
      });
    }
  }
  return finish(rows, entryList, months);
}

function finish(rows: LedgerRow[], entryList: LedgerEntry[], months: SavedMonth[]): Ledger {
  const totals = new Map<string, { label: string; debit: number; credit: number }>();
  for (const r of rows) {
    const t = totals.get(r.account) ?? { label: r.accountLabel, debit: 0, credit: 0 };
    t.debit += r.debit;
    t.credit += r.credit;
    totals.set(r.account, t);
  }
  const balance = [...totals.entries()].map(([account, t]) => ({ account, ...t })).sort((a, b) => a.account.localeCompare(b.account));
  return {
    rows,
    entries: entryList.length,
    entryList,
    monthsWithoutLines: months.filter((m) => !m.lines || !m.lines.txs.length).map(({ year, month }) => ({ year, month })),
    balance,
  };
}

const ymOf = (m: { year: number; month: number }) => `${m.year}-${String(m.month).padStart(2, "0")}`;

/** The part of a ledger that belongs to one saved month (YYYY-MM), keeping the numbers of the whole ledger. */
export function monthLedger(ledger: Ledger, months: SavedMonth[], ym: string): Ledger {
  return finish(
    ledger.rows.filter((r) => r.ym === ym),
    ledger.entryList.filter((e) => e.ym === ym),
    months.filter((m) => ymOf(m) === ym),
  );
}

/** An account number at the length the accountant's software wants (zeros added on the right); 0 = as is. */
export function padAccount(account: string, length = 0): string {
  return length > 0 && account.length < length ? account.padEnd(length, "0") : account;
}

const ymd = (iso: string) => iso.replaceAll("-", "").slice(0, 8);
/** 1234.5 € in cents → "1234,50" (no thousands separator, comma). */
export const fecAmount = (cents: number) =>
  `${cents < 0 ? "-" : ""}${Math.floor(Math.abs(cents) / 100)},${String(Math.abs(cents) % 100).padStart(2, "0")}`;

/** The FEC text: header line, then one line per ledger row. Accounts padded to `accountLength` when set. */
export function fecFile(ledger: Ledger, accountLength = 0): string {
  const out = [FEC_FIELDS.join("|")];
  for (const r of ledger.rows) {
    out.push(
      [
        JOURNAL.code,
        JOURNAL.label,
        r.num,
        ymd(r.date),
        padAccount(r.account, accountLength),
        fecText(r.accountLabel, 120),
        "",
        "",
        r.piece,
        ymd(r.date),
        r.label,
        fecAmount(r.debit),
        fecAmount(r.credit),
        "",
        "",
        ymd(r.date),
        "",
        "",
      ].join("|"),
    );
  }
  return out.join("\r\n") + "\r\n";
}

/**
 * FEC file name: SIREN (digits only) + FEC + closing date of the exercise. A single month's file adds
 * "_MM", the way the tax office's doctrine (BOI-CF-IOR-60-40-20) names a FEC split into monthly files.
 */
export function fecFileName(siren: string, closing: string, month?: number | null): string {
  return `${siren.replace(/\D/g, "")}FEC${ymd(closing)}${month ? `_${String(month).padStart(2, "0")}` : ""}.txt`;
}

/**
 * Months the FEC of `year` covers: the calendar year (Ventil's exercise), or from the business
 * start when `year` closes a first exercise longer than twelve months.
 */
export function fecPeriod(year: number, firstExerciseEnd: number, businessStart: string): { from: string; to: string } {
  const start = businessStart.slice(0, 7);
  const longFirst = firstExerciseEnd === year && /^\d{4}-\d{2}$/.test(start) && start < `${year}-01`;
  return { from: longFirst ? start : `${year}-01`, to: `${year}-12` };
}

/** ISO 8859-15 (Latin-9) bytes of a text; a character it lacks becomes its closest ASCII, else "?". */
export function latin9(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (LATIN9_SPECIAL[ch] !== undefined) out.push(LATIN9_SPECIAL[ch]);
    else if (code < 0x80 || (code >= 0xa0 && code <= 0xff && !LATIN9_REPLACED.has(code))) out.push(code);
    else if (ASCII_FALLBACK[ch] !== undefined) for (const c of ASCII_FALLBACK[ch]) out.push(c.charCodeAt(0));
    else {
      const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      out.push(base.length === 1 && base.charCodeAt(0) < 0x80 ? base.charCodeAt(0) : 0x3f);
    }
  }
  return Uint8Array.from(out);
}

/** Latin-9 characters that sit where Latin-1 had others. */
const LATIN9_SPECIAL: Record<string, number> = { "€": 0xa4, Š: 0xa6, š: 0xa8, Ž: 0xb4, ž: 0xb8, Œ: 0xbc, œ: 0xbd, Ÿ: 0xbe };
const LATIN9_REPLACED = new Set([0xa4, 0xa6, 0xa8, 0xb4, 0xb8, 0xbc, 0xbd, 0xbe]);
const ASCII_FALLBACK: Record<string, string> = {
  "\u2019": "'",
  "\u2018": "'",
  "\u201c": '"',
  "\u201d": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2026": "...",
  "\u2192": "->",
  "\u202f": " ",
};
