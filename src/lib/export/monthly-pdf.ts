import { PDFDocument, degrees, type PDFPage } from "pdf-lib";
import type { Cell, ExportTable } from "./accountant";
import { cashDest, classify, isTvaPayment, vatCents, type MonthLines } from "../bank/transactions";
import { categoryLabel } from "../categories";
import { accountFor } from "../pcg";
import type { Entry } from "../server/db";
import { DICTS, type Lang } from "../i18n";
import { MONTHLY_LABELS, irLabels } from "../i18n/exports";
import { H, M, W, clean, createReport, money, type ReportCompany } from "./pdf";
import type { MonthReceipts, MonthStatements, ReceiptFile } from "../bank/receipts";
import { cashCarry, pocketGroups } from "../planning/balances";
import { assetMonthCents, cumulate, type DatedAsset, type Settings } from "../pockets";
import { fromMonthIndex, monthIndex } from "../months";
import { toCents } from "../money";
import { jpegOrientation, receiptKind } from "./receipt-image";

/**
 * The month's PDF for the accountant: the saved month's figures, the pocket
 * transfers, TVA by rate, expenses by category, equipment, current account and every imported
 * bank line with how Ventil treated it. Same branded layout as the yearly file (pdf.ts).
 */

const c = toCents;
const e2 = (cents: number) => cents / 100;
const RATES = [0, 0.021, 0.055, 0.085, 0.1, 0.2];

/** Nearest standard French rate to an effective rate (within half a point), else the rate itself. */
export function snapRate(rate: number): number {
  const near = RATES.reduce((a, b) => (Math.abs(b - rate) < Math.abs(a - rate) ? b : a));
  return Math.abs(near - rate) <= 0.005 ? near : Math.round(rate * 1000) / 1000;
}

export interface MonthlyFile {
  title: string;
  band: string;
  intro: string[];
  kpis: [string, number][];
  figures: ExportTable;
  pockets: ExportTable;
  tva: ExportTable;
  tvaNote: string | null;
  categories: ExportTable;
  assets: ExportTable;
  cca: ExportTable;
  /** Main account cash at the start and end of the month (null for a month before the starting balance). */
  cash: ExportTable | null;
  /** Notes under the pockets table and the cash table. */
  pocketNotes: string[];
  cashNote: string | null;
  lines: ExportTable;
  note: string | null;
  noteTitle: string;
  none: string;
  /** Receipts list (null when receipts were not asked for). */
  receipts: ExportTable | null;
  /** Receipts to append, in order, with their caption. */
  appendix: { label: string; caption: string; file: ReceiptFile }[];
}

export function monthlyData(
  entry: Entry,
  lines: MonthLines | null,
  entries: Entry[],
  settings: Settings,
  lang: Lang,
  today = new Date().toISOString().slice(0, 10),
  receipts: MonthReceipts | null = null,
  /** Whether a receipt file can be put in the PDF (default: JPEG, PNG and PDF files). */
  embeddable: (f: ReceiptFile) => boolean = (f) => receiptKind(f.bytes) !== "other",
  /** FEC entry number of each bank line (BankTx.id → BQ000012), shown next to its receipts. */
  entryNums: Record<string, string> = {},
  /** Qonto's bank statements of the month, appended after the receipts (null when not asked for). */
  statements: MonthStatements | null = null,
  /** How many statement files can be put in the PDF (default: all). */
  statementsShown = statements?.files.length ?? 0,
): MonthlyFile {
  // A company at IR provisions income tax where IS would be: same columns, "IR" in the labels.
  const t = settings.taxRegime === "IR" ? irLabels(MONTHLY_LABELS[lang]) : MONTHLY_LABELS[lang];
  const d = DICTS[lang];
  const name = `${d.months[entry.month - 1]} ${entry.year}`;

  // ----- bank lines, with TVA per rate -----
  const lineRows: Cell[][] = [];
  const receiptRows: Cell[][] = [];
  const appendix: MonthlyFile["appendix"] = [];
  let missing = 0;
  const byRate = new Map<number, { baseOut: number; vatOut: number; baseIn: number; vatIn: number }>();
  if (lines) {
    for (const tx of [...lines.txs].sort((a, b) => a.date.localeCompare(b.date) || a.counterparty.localeCompare(b.counterparty))) {
      const ch = lines.choices[tx.id];
      if (!ch) continue;
      const ttc = c(tx.amount);
      const signed = tx.side === "credit" ? ttc : -ttc;
      let treatment: string;
      let vat: number | null = null;
      let ht: number | null = null;
      let category = "";
      const kind = classify(tx).kind;
      const account = accountFor(tx, ch, kind, settings.legalForm);
      if (ch.assignment === "exclude") {
        const dest = cashDest(tx, ch, kind);
        treatment =
          dest === "cca"
            ? tx.side === "credit"
              ? t.t.ccaIn
              : t.t.ccaOut
            : dest === "other" || dest === "loan" || dest === "capital" || dest === "dividend"
              ? tx.side === "credit"
                ? t.t.otherIn
                : t.t.otherOut
              : kind === "urssaf"
                ? t.t.urssaf
                : kind === "tax"
                  ? isTvaPayment(tx)
                    ? t.t.tvaPaid
                    : t.t.isCfe
                  : kind === "salary"
                    ? t.t.salary
                    : kind === "internal"
                      ? t.t.internal
                      : kind === "financing"
                        ? t.t.financing
                        : t.t.excluded;
      } else {
        const v = vatCents(tx, ch.vatRate);
        const sign = (ch.assignment === "revenue") === (tx.side === "credit") ? 1 : -1;
        vat = (tx.side === "credit" ? 1 : -1) * v;
        ht = (tx.side === "credit" ? 1 : -1) * (ttc - v);
        const isAsset = ch.assignment === "expense" && tx.side === "debit" && !!ch.assetYears;
        treatment = ch.assignment === "revenue" ? t.t.revenue : isAsset ? t.t.asset(ch.assetYears!) : t.t.expense;
        if (ch.assignment === "expense") category = categoryLabel(d.cat, ch.category?.trim() || "other");
        const rate = ttc - v > 0 ? snapRate(v / (ttc - v)) : 0;
        const b = byRate.get(rate) ?? { baseOut: 0, vatOut: 0, baseIn: 0, vatIn: 0 };
        if (ch.assignment === "revenue") {
          b.baseOut += sign * (ttc - v);
          b.vatOut += sign * v;
        } else {
          b.baseIn += sign * (ttc - v);
          b.vatIn += sign * v;
        }
        byRate.set(rate, b);
      }
      const ref = [tx.reference, tx.note].filter(Boolean).join(" · ");
      const row: Cell[] = [
        tx.date,
        tx.counterparty,
        treatment,
        category,
        account,
        e2(signed),
        vat === null ? null : e2(vat),
        ht === null ? null : e2(ht),
      ];
      if (receipts) {
        const lr = receipts.byLine[tx.id];
        const labels: string[] = [];
        for (const file of lr?.files ?? []) {
          const label = `J${receiptRows.length + 1}`;
          labels.push(label);
          const ok = embeddable(file);
          receiptRows.push([
            label,
            entryNums[tx.id] ?? "",
            tx.date,
            tx.counterparty,
            e2(signed),
            file.name,
            ok ? t.embedded : t.notEmbeddable(file.type),
          ]);
          const capLabel = entryNums[tx.id] ? `${label} · ${entryNums[tx.id]}` : label;
          if (ok)
            appendix.push({
              label,
              file,
              caption: t.rCaption(capLabel, t.day(tx.date), tx.counterparty, money(e2(signed), lang), file.name),
            });
        }
        for (let i = 0; i < (lr?.failed ?? 0); i++) {
          const label = `J${receiptRows.length + 1}`;
          labels.push(label);
          receiptRows.push([label, entryNums[tx.id] ?? "", tx.date, tx.counterparty, e2(signed), "—", t.failed]);
        }
        const counts = ch.assignment !== "exclude";
        if (labels.length) row.push(labels.join(", "));
        else if (lr?.status === "lost") row.push(t.r.lost);
        else if (counts && lr?.status === "missing") {
          missing++;
          row.push(t.r.missing);
        } else row.push(counts && lr?.status === "unknown" ? t.r.unknown : "");
      }
      row.push(ref);
      lineRows.push(row);
    }
  }
  const linesTable: ExportTable = {
    name: t.lines,
    head: [t.date, t.who, t.treatment, t.category, t.account, t.ttc, t.vat, t.ht, ...(receipts ? [t.receipt] : []), t.reference],
    rows: lineRows,
    money: [5, 6, 7],
    textLast: true,
    stretch: 1,
    empty: t.noLines,
  };

  // ----- TVA by rate (from the lines), else the month's totals -----
  const rates = [...byRate.entries()].sort((a, b) => b[0] - a[0]);
  const pct = (r: number) => `${(r * 100).toFixed((r * 100) % 1 ? 1 : 0).replace(".", lang === "fr" ? "," : ".")} %`;
  const tvaRows: Cell[][] = rates.length
    ? [
        ...rates.map(([r, b]) => [pct(r), e2(b.baseOut), e2(b.vatOut), e2(b.baseIn), e2(b.vatIn)]),
        [t.total, entry.revenue.ht, entry.revenue.tva, entry.expenses.ht, entry.expenses.tva],
      ]
    : [[t.total, entry.revenue.ht, entry.revenue.tva, entry.expenses.ht, entry.expenses.tva]];
  const linesSum = rates.reduce((s, [, b]) => s + b.vatOut - b.vatIn, 0);
  // When the saved month was edited after the import, the lines no longer add up to it: say so.
  const tvaNote = !rates.length
    ? null
    : Math.abs(linesSum - (c(entry.revenue.tva) - c(entry.expenses.tva))) > rates.length
      ? t.tvaMismatch
      : t.tvaNote;

  // ----- expenses by category -----
  const cats = Object.entries(entry.input.categories ?? {})
    .filter((x): x is [string, number] => !!x[1])
    .sort((a, b) => b[1] - a[1]);
  const catTotal = cats.reduce((s, [, v]) => s + c(v), 0);
  const categories: ExportTable = {
    name: t.categories,
    head: [t.category, t.amount, t.share],
    rows: cats.length
      ? [...cats.map(([k, v]) => [categoryLabel(d.cat, k), v, catTotal ? c(v) / catTotal : 0]), [t.total, e2(catTotal), 1]]
      : [],
    money: [1],
    percent: [2],
    total: cats.length > 0,
  };

  // ----- equipment depreciating this month -----
  const all: DatedAsset[] = entries.flatMap((e) => (e.input.assets ?? []).map((a) => ({ ...a, year: e.year, month: e.month })));
  const idx = monthIndex(entry.year, entry.month);
  const assetRows: Cell[][] = [];
  let depTotal = 0;
  for (const a of all) {
    const dep = assetMonthCents(a, entry.year, entry.month);
    if (!dep && !(a.year === entry.year && a.month === entry.month)) continue;
    let acc = 0;
    for (let i = monthIndex(a.year, a.month); i <= idx; i++) {
      const m = fromMonthIndex(i);
      acc += assetMonthCents(a, m.year, m.month);
    }
    depTotal += dep;
    assetRows.push([
      a.label || "—",
      `${String(a.month).padStart(2, "0")}/${a.year}`,
      a.years,
      a.amountHt,
      e2(dep),
      e2(c(a.amountHt) - acc),
    ]);
  }
  if (assetRows.length > 1)
    assetRows.push([
      t.total,
      null,
      null,
      e2(assetRows.reduce((s, r) => s + c(r[3] as number), 0)),
      e2(depTotal),
      e2(assetRows.reduce((s, r) => s + c(r[5] as number), 0)),
    ]);

  // ----- current account -----
  const cum = cumulate(entries, settings.ccaOpening);
  const after = cum.find((r) => r.row.year === entry.year && r.row.month === entry.month)?.ccaBalance ?? settings.ccaOpening;
  const before = e2(c(after) - c(entry.ccaIn) + c(entry.ccaOut));

  const figures: [string, number][] = [
    [t.revenueHt, entry.revenue.ht],
    [t.tvaCollected, entry.revenue.tva],
    [t.revenueTtc, entry.revenue.ttc],
    [t.expensesHt, entry.expenses.ht],
    [t.tvaDeductible, entry.expenses.tva],
    [t.expensesTtc, entry.expenses.ttc],
    [t.assetsHt, entry.assetsHt],
    [t.depreciation, entry.depreciation],
    [t.netPay, entry.netRemuneration],
    [t.isBase, entry.isBase],
    [t.isAmount, entry.isAmount],
    [t.cfe, entry.cfeProvision],
  ];
  const pocketRows: Cell[][] = [
    [t.pTva, Math.max(0, entry.tvaPocket), entry.tvaPaid, e2(Math.max(0, c(entry.tvaPocket)) - c(entry.tvaPaid))],
    [t.pUrssaf, entry.urssafPocket, entry.urssafDebitPaid, e2(c(entry.urssafPocket) - c(entry.urssafDebitPaid))],
    [t.pIsCfe, entry.isCfePocket, entry.isCfePaid, e2(c(entry.isCfePocket) - c(entry.isCfePaid))],
  ];
  pocketRows.push([t.total, ...[1, 2, 3].map((i) => e2(pocketRows.reduce((s, r) => s + c(r[i] as number), 0)))]);

  const pocketNotes: string[] = [];
  if (entry.urssafSkipped > 0) pocketNotes.push(t.urssafSkipped(money(entry.urssafSkipped, lang)));
  const tax = settings.taxRegime === "IR" ? "IR" : "IS";
  if (entry.isSkipped > 0 && entry.isBacklog) {
    const u = entry.isBacklog.until;
    pocketNotes.push(t.isSkipped(tax, money(entry.isSkipped, lang), `${String(u.month).padStart(2, "0")}/${u.year}`));
  }
  if (entry.isCatchUp > 0) pocketNotes.push(t.isCatchUp(tax, money(entry.isCatchUp, lang)));
  if (entry.tvaPocket < 0) pocketNotes.push(t.tvaCredit(money(-entry.tvaPocket, lang)));
  const pocketName = { tva: "TVA", urssaf: "URSSAF", isCfe: settings.taxRegime === "IR" ? "IR + CFE" : "IS + CFE" } as const;
  const amountOf = { tva: Math.max(0, entry.tvaPocket), urssaf: entry.urssafPocket, isCfe: entry.isCfePocket };
  for (const g of pocketGroups(settings.pocketShare)) {
    if (g.members.length < 2) continue;
    const names = g.members.map((p) => pocketName[p]).join(t.and);
    pocketNotes.push(t.shared(names, money(e2(g.members.reduce((s, p) => s + c(amountOf[p]), 0)), lang)));
  }

  // ----- main account cash -----
  const carry = cashCarry(entries, settings.mainOpening).get(`${entry.year}-${entry.month}`);
  const otherInAll = e2(c(entry.otherIn) + c(entry.loanIn ?? 0) + c(entry.capitalIn ?? 0) + c(entry.dividendsIn ?? 0));
  const cash: ExportTable | null = carry
    ? {
        name: t.cash,
        head: [t.item, t.amount],
        rows: [
          [t.cashOpen, carry.opening],
          [t.cashIn, entry.revenue.ttc],
          [t.cashExp, entry.expenses.ttc],
          [t.cashPay, entry.netRemuneration],
          [t.cashPockets, entry.totalPockets],
          ...(entry.ccaIn || entry.ccaOut ? [[t.cashCca, e2(c(entry.ccaIn) - c(entry.ccaOut))] as Cell[]] : []),
          // Dividends, loans and capital stay in "other money in" here: this PDF's layout is fixed.
          ...(otherInAll ? [[t.cashOtherIn, otherInAll] as Cell[]] : []),
          ...(entry.otherOut ? [[t.cashOtherOut, entry.otherOut] as Cell[]] : []),
          [t.cashClose, carry.closing],
        ],
        money: [1],
        total: true,
      }
    : null;
  const first = entries.reduce((m, e) => Math.min(m, monthIndex(e.year, e.month)), Infinity);
  const monthName = (k: number) => {
    const m = fromMonthIndex(k);
    return `${String(m.month).padStart(2, "0")}/${m.year}`;
  };
  const cashNote = !carry
    ? null
    : settings.mainOpening?.month
      ? t.cashFromSettings(money(settings.mainOpening.amount, lang), settings.mainOpening.month.split("-").reverse().join("/"))
      : t.cashFromZero(monthName(first));

  const intro = [t.generated(t.day(today))];
  intro.push(t.regime(settings.legalForm, settings.taxRegime === "IR"));
  intro.push(
    lines ? t.source(lines.txs.length, lines.source === "api" ? t.srcApi : t.srcCsv, t.day(lines.importedAt.slice(0, 10))) : t.noLines,
  );
  if (receipts && lines)
    intro.push(
      receipts.problem === "disabled" ? t.rDisabled : receipts.problem === "error" ? t.rError : t.rSummary(appendix.length, missing),
    );
  // The statement line only when it says something: joined, or refused / failed for a month that is over.
  if (statements && statementsShown) intro.push(t.sSummary(statementsShown));
  else if (statements?.problem === "denied") intro.push(t.sDenied);
  else if (statements?.problem === "error") intro.push(t.sError);

  return {
    title: t.title(name),
    band: t.band(name),
    intro,
    kpis: [
      [t.revenueHt, entry.revenue.ht],
      [t.expensesHt, entry.expenses.ht],
      [t.transfer, entry.totalPockets],
      [t.spendable, entry.spendable],
    ],
    figures: { name: t.figures, head: [t.item, t.amount], rows: figures, money: [1] },
    pockets: { name: t.pockets, head: [t.pocket, t.transfer, t.paid, t.net], rows: pocketRows, money: [1, 2, 3], total: true },
    tva: { name: t.tva, head: [t.rate, t.baseOut, t.vatOut, t.baseIn, t.vatIn], rows: tvaRows, money: [1, 2, 3, 4], total: true },
    tvaNote,
    categories,
    assets: {
      name: t.assets,
      head: [t.label, t.bought, t.years, t.priceHt, t.monthDep, t.nbv],
      rows: assetRows,
      money: [3, 4, 5],
      total: assetRows.length > 1,
      empty: t.none,
    },
    cca: {
      name: t.cca,
      head: [t.item, t.amount],
      rows: [
        [t.opening, before],
        [t.ccaIn, entry.ccaIn],
        [t.ccaOut, entry.ccaOut],
        [t.closing, after],
      ],
      money: [1],
    },
    cash,
    pocketNotes,
    cashNote,
    lines: linesTable,
    note: entry.note,
    noteTitle: t.note,
    none: t.none,
    receipts:
      receipts && lines
        ? { name: t.receipts, head: ["N°", t.entryNum, t.date, t.who, t.ttc, t.file, t.inPdf], rows: receiptRows, money: [4], stretch: 5 }
        : null,
    appendix,
  };
}

export async function monthlyPdf(
  entry: Entry,
  lines: MonthLines | null,
  entries: Entry[],
  settings: Settings,
  lang: Lang,
  receipts: MonthReceipts | null = null,
  company: ReportCompany = null,
  entryNums: Record<string, string> = {},
  statements: MonthStatements | null = null,
): Promise<Uint8Array> {
  // PDF receipts that pdf-lib cannot open (encrypted, damaged) are listed but not appended.
  const pdfs = new Map<string, PDFDocument>();
  for (const lr of Object.values(receipts?.byLine ?? {})) {
    for (const file of lr.files) {
      if (receiptKind(file.bytes) !== "pdf") continue;
      try {
        const d = await PDFDocument.load(file.bytes, { ignoreEncryption: false, updateMetadata: false });
        if (d.getPageCount()) pdfs.set(file.id, d);
      } catch {
        /* not embeddable */
      }
    }
  }
  const embeddable = (f: ReceiptFile) => {
    const k = receiptKind(f.bytes);
    return k === "jpg" || k === "png" || pdfs.has(f.id);
  };
  const statementPdfs: { account: string; doc: PDFDocument }[] = [];
  for (const s of statements?.files ?? []) {
    try {
      const d = await PDFDocument.load(s.bytes, { ignoreEncryption: false, updateMetadata: false });
      if (d.getPageCount()) statementPdfs.push({ account: s.account, doc: d });
    } catch {
      /* not embeddable: it stays in the ZIP */
    }
  }
  const f = monthlyData(
    entry,
    lines,
    entries,
    settings,
    lang,
    undefined,
    receipts,
    embeddable,
    entryNums,
    statements,
    statementPdfs.length,
  );
  const r = await createReport(f.title, f.band, lang, f.none, company);
  r.title(f.title, f.intro);
  r.kpis(f.kpis);
  r.twoColumns(f.figures);
  r.section(f.pockets);
  for (const n of f.pocketNotes) r.note(n);
  if (f.cash) {
    r.section(f.cash);
    if (f.cashNote) r.note(f.cashNote);
  }
  r.section(f.tva);
  if (f.tvaNote) r.note(f.tvaNote);
  if (f.note) {
    // Keep the heading with the first lines of the note.
    r.space(18, 30 + 30);
    r.heading(f.noteTitle);
    r.note(f.note, true);
  }
  r.section(f.categories);
  r.section(f.assets);
  r.section(f.cca);
  r.section(f.lines);
  if (f.receipts && f.receipts.rows.length) r.section(f.receipts);
  r.finish(f.intro[0]);

  // ----- appendix: one page per image, the pages of each PDF, each with its caption -----
  const { doc, fonts } = r;
  const caption = (page: PDFPage, text: string) => {
    const { width, height } = page.getSize();
    const s = clean(text);
    const size = 7.5;
    let shown = s;
    while (shown.length > 8 && fonts.bold.widthOfTextAtSize(shown, size) > width - 40) shown = `${shown.slice(0, -2)}…`;
    const w = fonts.bold.widthOfTextAtSize(shown, size);
    page.drawSvgPath(`M 3 0 H ${w + 13} A 3 3 0 0 1 ${w + 16} 3 V 13 A 3 3 0 0 1 ${w + 13} 16 H 3 A 3 3 0 0 1 0 13 V 3 A 3 3 0 0 1 3 0 Z`, {
      x: 12,
      y: height - 8,
      color: r.colors.BRAND,
      opacity: 0.94,
    });
    page.drawText(shown, { x: 20, y: height - 19, size, font: fonts.bold, color: r.colors.WHITE });
  };
  for (const a of f.appendix) {
    const kind = receiptKind(a.file.bytes);
    if (kind === "pdf") {
      const src = pdfs.get(a.file.id)!;
      const pages = await doc.copyPages(src, src.getPageIndices());
      pages.forEach((p, i) => {
        doc.addPage(p);
        caption(p, pages.length > 1 ? `${a.caption} · ${i + 1}/${pages.length}` : a.caption);
      });
      continue;
    }
    const img = kind === "jpg" ? await doc.embedJpg(a.file.bytes) : await doc.embedPng(a.file.bytes);
    const o = kind === "jpg" ? jpegOrientation(a.file.bytes) : 1;
    const turned = o === 6 || o === 8;
    // Size as displayed (after the EXIF turn); A4 portrait for tall images, landscape for wide ones.
    const dw = turned ? img.height : img.width;
    const dh = turned ? img.width : img.height;
    const [pw, ph] = dw > dh ? [W, H] : [H, W];
    const page = doc.addPage([pw, ph]);
    const box = { w: pw - 2 * M, h: ph - 2 * M - 24 };
    const scale = Math.min(box.w / dw, box.h / dh, 2);
    const iw = img.width * scale;
    const ih = img.height * scale;
    const x0 = (pw - dw * scale) / 2;
    const y0 = M + (box.h - dh * scale) / 2;
    // pdf-lib turns around the drawing point: shift it so the turned image lands in the box.
    if (o === 6) page.drawImage(img, { x: x0, y: y0 + iw, width: iw, height: ih, rotate: degrees(-90) });
    else if (o === 8) page.drawImage(img, { x: x0 + ih, y: y0, width: iw, height: ih, rotate: degrees(90) });
    else if (o === 3) page.drawImage(img, { x: x0 + iw, y: y0 + ih, width: iw, height: ih, rotate: degrees(180) });
    else page.drawImage(img, { x: x0, y: y0, width: iw, height: ih });
    caption(page, a.caption);
  }
  // ----- then Qonto's bank statements, page by page -----
  const t = MONTHLY_LABELS[lang];
  const period = `${DICTS[lang].months[entry.month - 1]} ${entry.year}`;
  for (const s of statementPdfs) {
    const pages = await doc.copyPages(s.doc, s.doc.getPageIndices());
    pages.forEach((p, i) => {
      doc.addPage(p);
      caption(p, t.sCaption(period, statementPdfs.length > 1 ? s.account : "", i + 1, pages.length));
    });
  }
  return doc.save();
}
