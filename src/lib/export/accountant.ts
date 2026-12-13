import ExcelJS from "exceljs";
import { categoryBreakdown, categoryLabel, type CategoryRow } from "../categories";
import type { Entry } from "../server/db";
import { DICTS, type Lang } from "../i18n";
import { ACCOUNTANT_LABELS, irLabels } from "../i18n/exports";
import type { Invoice } from "../server/invoices";
import { cashCarry } from "../planning/balances";
import { assetMonthCents, cumulate, type DatedAsset, type Settings } from "../pockets";
import { buildLedger, type SavedMonth } from "./fec";
import { toCents } from "../money";

/**
 * Yearly workbook for the accountant: summary, month by month detail, expenses by
 * category, equipment and depreciation, shareholder current account, invoices. Built from the
 * saved months; every figure is Ventil's provisioning estimate, to be checked against the books.
 */

const EUR = '#,##0.00 "€";-#,##0.00 "€"';
const c = toCents;
const sum = (xs: number[]) => xs.reduce((a, b) => a + c(b), 0) / 100;

function header(ws: ExcelJS.Worksheet, row: ExcelJS.Row) {
  row.font = { bold: true };
  row.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE4E4E7" } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
  ws.views = [{ state: "frozen", ySplit: row.number }];
}

function money(ws: ExcelJS.Worksheet, cols: number[]) {
  for (const i of cols) ws.getColumn(i).numFmt = EUR;
}

export type Cell = string | number | null;

/** One table of the yearly file. `money` / `percent` are 0-based column indices. */
export interface ExportTable {
  name: string;
  head: string[];
  rows: Cell[][];
  money: number[];
  percent?: number[];
  /** The last row is a total (bold). */
  total?: boolean;
  /** Last column is free text (wide). */
  textLast?: boolean;
  /** PDF: column that takes the spare width (default 0). */
  stretch?: number;
  /** PDF: a column of row totals (the year), set in bold on a tint. */
  totalCol?: number;
  /** PDF: text shown when there are no rows (default: the file's "none"). */
  empty?: string;
}

export interface AccountantFile {
  title: string;
  intro: string[];
  summary: ExportTable;
  /** One row per month (Excel). */
  months: ExportTable;
  /** Same figures, one row per item and one column per month (PDF, fits a page). */
  monthsByItem: ExportTable;
  categories: ExportTable;
  assets: ExportTable;
  cca: ExportTable;
  invoices: ExportTable;
  /** Totals per PCG account from the imported lines (trial balance of the bank journal). */
  accounts: ExportTable;
  /** Every entry line of the bank journal (Excel). */
  journal: ExportTable;
  none: string;
}

/** Everything the yearly file holds, shared by the Excel and PDF versions. */
export function accountantData(
  entries: Entry[],
  invoices: Invoice[],
  settings: Settings,
  year: number,
  lang: Lang,
  today = new Date().toISOString().slice(0, 10),
  /** The year's saved months with their imported lines, for the accounts and the journal. */
  lineMonths: SavedMonth[] = [],
): AccountantFile {
  // A company at IR provisions income tax where IS would be: same columns, "IR" in the labels.
  const t = settings.taxRegime === "IR" ? irLabels(ACCOUNTANT_LABELS[lang]) : ACCOUNTANT_LABELS[lang];
  const d = DICTS[lang];
  const rows = entries.filter((e) => e.year === year).sort((a, b) => a.month - b.month);
  const assets: DatedAsset[] = entries.flatMap((e) => (e.input.assets ?? []).map((a) => ({ ...a, year: e.year, month: e.month })));
  const depYear = (a: DatedAsset, y: number) =>
    Array.from({ length: 12 }, (_, i) => assetMonthCents(a, y, i + 1)).reduce((s, x) => s + x, 0) / 100;
  const cum = cumulate(entries, settings.ccaOpening);
  const ccaEnd = [...cum].reverse().find((r) => r.row.year <= year)?.ccaBalance ?? settings.ccaOpening;

  // Main account cash: opening of the year's first counted month and closing of its last.
  const carry = cashCarry(entries, settings.mainOpening);
  const counted = rows.map((r) => carry.get(`${r.year}-${r.month}`)).filter((x) => x !== undefined);
  const cashYear: [string, number][] = counted.length
    ? [
        [t.cashStart, counted[0].opening],
        [t.cashEnd, counted[counted.length - 1].closing],
      ]
    : [];

  // Dividends, loans and capital received: listed only in a year that has some.
  const extraIn = (
    [
      [t.dividendsIn, (e) => e.dividendsIn ?? 0],
      [t.dividendsTaxed, (e) => (e.dividendsIn ? (e.dividendsTaxed ?? 0) : 0)],
      [t.loanIn, (e) => e.loanIn ?? 0],
      [t.capitalIn, (e) => e.capitalIn ?? 0],
    ] as [string, (e: Entry) => number][]
  ).filter(([, get]) => rows.some((r) => get(r) !== 0));

  const summary: [string, number][] = [
    [t.revenueHt, sum(rows.map((r) => r.revenue.ht))],
    [t.tvaCollected, sum(rows.map((r) => r.revenue.tva))],
    [t.revenueTtc, sum(rows.map((r) => r.revenue.ttc))],
    [t.expensesHt, sum(rows.map((r) => r.expenses.ht))],
    [t.tvaDeductible, sum(rows.map((r) => r.expenses.tva))],
    [t.expensesTtc, sum(rows.map((r) => r.expenses.ttc))],
    [t.assetsHt, sum(rows.map((r) => r.assetsHt))],
    [t.depreciation, sum(assets.map((a) => depYear(a, year)))],
    [t.netPay, sum(rows.map((r) => r.netRemuneration))],
    [t.urssafPocket, sum(rows.map((r) => r.urssafPocket))],
    [t.urssafPaid, sum(rows.map((r) => r.urssafDebitPaid))],
    [t.isBase, sum(rows.map((r) => r.isBase))],
    [t.isAmount, sum(rows.map((r) => r.isAmount))],
    [t.cfe, sum(rows.map((r) => r.cfeProvision))],
    [t.tvaPocket, sum(rows.map((r) => r.tvaPocket))],
    [t.tvaPaid, sum(rows.map((r) => r.tvaPaid))],
    [t.isCfePaid, sum(rows.map((r) => r.isCfePaid))],
    [t.ccaIn, sum(rows.map((r) => r.ccaIn))],
    [t.ccaOut, sum(rows.map((r) => r.ccaOut))],
    [t.ccaEnd, ccaEnd],
    [t.otherIn, sum(rows.map((r) => r.otherIn))],
    [t.otherOut, sum(rows.map((r) => r.otherOut))],
    ...extraIn.map(([label, get]) => [label, sum(rows.map(get))] as [string, number]),
    [t.spendable, sum(rows.map((r) => r.spendable))],
    ...cashYear,
  ];

  const figures: [string, (e: Entry) => number][] = [
    [t.revenueHt, (e) => e.revenue.ht],
    [t.tvaCollected, (e) => e.revenue.tva],
    [t.revenueTtc, (e) => e.revenue.ttc],
    [t.expensesHt, (e) => e.expenses.ht],
    [t.tvaDeductible, (e) => e.expenses.tva],
    [t.expensesTtc, (e) => e.expenses.ttc],
    [t.assetsHt, (e) => e.assetsHt],
    [t.depreciation, (e) => e.depreciation],
    [t.netPay, (e) => e.netRemuneration],
    [t.urssafPocket, (e) => e.urssafPocket],
    [t.urssafPaid, (e) => e.urssafDebitPaid],
    [t.isBase, (e) => e.isBase],
    [t.isAmount, (e) => e.isAmount],
    [t.cfe, (e) => e.cfeProvision],
    [t.tvaPaid, (e) => e.tvaPaid],
    [t.isCfePaid, (e) => e.isCfePaid],
    [t.ccaIn, (e) => e.ccaIn],
    [t.ccaOut, (e) => e.ccaOut],
    [t.otherIn, (e) => e.otherIn],
    [t.otherOut, (e) => e.otherOut],
    ...extraIn,
    [t.spendable, (e) => e.spendable],
  ];
  const monthNames = rows.map((r) => d.months[r.month - 1]);
  const moneyRange = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

  const months: ExportTable = {
    name: t.months,
    head: [t.month, ...figures.map(([h]) => h), t.note],
    rows: [
      ...rows.map((e) => [d.months[e.month - 1], ...figures.map(([, f]) => f(e)), e.note]),
      ...(rows.length ? [[t.total, ...figures.map(([, f]) => sum(rows.map(f))), null]] : []),
    ],
    money: moneyRange(1, figures.length),
    total: rows.length > 0,
    textLast: true,
  };
  const monthsByItem: ExportTable = {
    name: t.months,
    head: [t.item, ...monthNames, t.total],
    rows: figures.map(([h, f]) => [h, ...rows.map(f), sum(rows.map(f))]),
    money: moneyRange(1, rows.length + 1),
    totalCol: rows.length + 1,
  };

  const br = categoryBreakdown(entries as CategoryRow[], year);
  const catMonths = rows.map((r) => r.month);
  const categories: ExportTable = {
    name: t.categories,
    head: [t.category, ...catMonths.map((m) => d.months[m - 1]), t.total, t.share],
    rows: [
      ...br.lines.map((l) => [categoryLabel(d.cat, l.key), ...catMonths.map((m) => l.months[m - 1] || null), l.total, l.share]),
      ...(br.lines.length ? [[t.total, ...catMonths.map((m) => sum(br.lines.map((l) => l.months[m - 1]))), br.total, 1]] : []),
    ],
    money: moneyRange(1, catMonths.length + 1),
    percent: [catMonths.length + 2],
    totalCol: catMonths.length + 1,
    total: br.lines.length > 0,
  };

  const assetRows: Cell[][] = [];
  for (const a of assets.filter((x) => x.year <= year)) {
    let acc = 0;
    for (let y = a.year; y <= year; y++) acc += c(depYear(a, y));
    const dep = depYear(a, year);
    if (dep === 0 && a.year < year && acc >= c(a.amountHt)) continue; // fully depreciated before this year
    assetRows.push([
      a.label || "—",
      `${String(a.month).padStart(2, "0")}/${a.year}`,
      a.years,
      a.amountHt,
      dep,
      acc / 100,
      (c(a.amountHt) - acc) / 100,
    ]);
  }
  const before = [...cum].reverse().find((r) => r.row.year < year)?.ccaBalance ?? settings.ccaOpening;
  const inYear = (s: string | null) => !!s && s.startsWith(`${year}-`);

  const ledger = buildLedger(
    lineMonths.filter((m) => m.year === year),
    settings.legalForm,
  );
  const e2 = (cents: number) => cents / 100;
  const withLines = lineMonths.filter((m) => m.year === year && m.lines?.txs.length).length;
  const totalD = ledger.balance.reduce((a, b) => a + b.debit, 0);
  const totalC = ledger.balance.reduce((a, b) => a + b.credit, 0);
  const accounts: ExportTable = {
    name: t.accounts,
    head: [t.account, t.accountName, t.debit, t.credit, t.solde],
    rows: ledger.balance.length
      ? [
          ...ledger.balance.map((b) => [b.account, b.label, e2(b.debit), e2(b.credit), e2(b.debit - b.credit)]),
          [t.total, null, e2(totalD), e2(totalC), e2(totalD - totalC)],
        ]
      : [],
    money: [2, 3, 4],
    total: ledger.balance.length > 0,
    stretch: 1,
    empty: t.accountsNone,
  };
  const journal: ExportTable = {
    name: t.journal,
    head: [t.entryNum, t.date, t.account, t.accountName, t.entryLabel, t.piece, t.debit, t.credit],
    rows: ledger.rows.map((r) => [
      r.num,
      r.date,
      r.account,
      r.accountLabel,
      r.label,
      r.piece,
      r.debit ? e2(r.debit) : null,
      r.credit ? e2(r.credit) : null,
    ]),
    money: [6, 7],
    empty: t.accountsNone,
  };

  return {
    title: t.title(year),
    intro: [
      t.generated(t.day(today)),
      t.savedMonths(rows.length),
      t.regime(settings.legalForm, settings.taxRegime === "IR"),
      ...(withLines ? [t.coverage(withLines, rows.length)] : []),
    ],
    accounts,
    journal,
    summary: { name: t.summary, head: [t.item, t.amount], rows: summary, money: [1] },
    months,
    monthsByItem,
    categories,
    assets: {
      name: t.assets,
      head: [t.label, t.bought, t.years, t.priceHt, t.yearDep(year), t.cumDep(year), t.nbv(year)],
      rows: assetRows,
      money: [3, 4, 5, 6],
    },
    cca: {
      name: t.cca,
      head: [t.month, t.ccaIn, t.ccaOut, t.balance],
      rows: [
        [t.opening, null, null, before],
        ...cum
          .filter((x) => x.row.year === year)
          .map((r) => [d.months[r.row.month - 1], r.row.ccaIn || null, r.row.ccaOut || null, r.ccaBalance]),
      ],
      money: [1, 2, 3],
    },
    invoices: {
      name: t.invoices,
      head: [t.client, t.number, t.issued, t.due, t.paid, t.status, t.amount, t.note],
      rows: invoices
        .filter((x) => inYear(x.issuedOn) || inYear(x.dueOn) || inYear(x.paidOn))
        .sort((a, b) => (a.issuedOn ?? a.dueOn).localeCompare(b.issuedOn ?? b.dueOn))
        .map((i) => [i.client, i.number, i.issuedOn, i.dueOn, i.paidOn, i.paidOn ? t.statusPaid : t.statusOpen, i.amountTtc, i.note]),
      money: [6],
      textLast: true,
    },
    none: t.none,
  };
}

export async function accountantWorkbook(
  entries: Entry[],
  invoices: Invoice[],
  settings: Settings,
  year: number,
  lang: Lang,
  company: { name: string; siren: string; address: string } | null = null,
  lineMonths: SavedMonth[] = [],
): Promise<Buffer> {
  const f = accountantData(entries, invoices, settings, year, lang, undefined, lineMonths);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ventil";
  wb.created = new Date();

  const s = wb.addWorksheet(f.summary.name);
  s.columns = [{ width: 44 }, { width: 18 }];
  if (company?.name) s.addRow([company.name]).font = { bold: true, size: 16 };
  const sub = company
    ? [company.siren && `SIREN ${company.siren}`, ...company.address.split(/\n+/)]
        .map((x) => x.trim())
        .filter(Boolean)
        .join(" · ")
    : "";
  if (sub) s.addRow([sub]).font = { color: { argb: "FF71717A" } };
  s.addRow([f.title]).font = { bold: true, size: 14 };
  s.addRow([f.intro[0]]).font = { italic: true, color: { argb: "FF71717A" } };
  s.addRow([f.intro[1]]);
  for (const line of f.intro.slice(2)) s.addRow([line]);
  s.addRow([]);
  header(s, s.addRow(f.summary.head));
  for (const r of f.summary.rows) s.addRow(r);
  money(s, [2]);

  for (const tbl of [f.months, f.categories, f.assets, f.cca, f.invoices, f.accounts, f.journal]) {
    const ws = wb.addWorksheet(tbl.name);
    const wide = tbl === f.accounts ? [1] : tbl === f.journal ? [3, 4] : [];
    ws.columns = tbl.head.map((_, i) => ({
      width: wide.includes(i) ? 44 : i === 0 ? (tbl === f.accounts ? 12 : 30) : tbl.textLast && i === tbl.head.length - 1 ? 40 : 15,
    }));
    header(ws, ws.addRow(tbl.head));
    tbl.rows.forEach((r, ri) => {
      const isTotal = tbl.total && ri === tbl.rows.length - 1;
      // The months sheet's total row uses SUM formulas so the accountant can edit the months.
      const values =
        isTotal && tbl === f.months
          ? r.map((v, ci) => {
              if (!tbl.money.includes(ci)) return v;
              const col = ws.getColumn(ci + 1).letter;
              return { formula: `SUM(${col}2:${col}${tbl.rows.length})`, result: v as number };
            })
          : r;
      const row = ws.addRow(values);
      if (isTotal) row.font = { bold: true };
    });
    money(
      ws,
      tbl.money.map((i) => i + 1),
    );
    for (const i of tbl.percent ?? []) ws.getColumn(i + 1).numFmt = "0.0%";
    if (ws.rowCount <= 1) ws.addRow([tbl.empty ?? f.none]).font = { italic: true };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
