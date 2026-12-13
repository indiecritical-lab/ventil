import ExcelJS from "exceljs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { classify, type BankTx, type MonthLines } from "../bank/transactions";
import { accountFor, accountLabel, isAccount, lineEntry, suggestAccount } from "../pcg";
import { closeDb, getDb, getSettings, listEntries, listLines, upsertEntry } from "../server/db";
import { DEFAULT_INPUT } from "../pockets";
import { accountantWorkbook } from "./accountant";
import { FEC_FIELDS, buildLedger, fecAmount, fecFile, fecFileName, fecPeriod, latin9, monthLedger, padAccount } from "./fec";
import { monthZip } from "./month-zip";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tx = (
  id: string,
  date: string,
  side: "credit" | "debit",
  amount: number,
  counterparty: string,
  category: string | null,
  extra: Partial<BankTx> = {},
): BankTx =>
  ({
    id,
    date,
    side,
    amount,
    counterparty,
    category,
    method: "transfer",
    vatAmount: null,
    note: null,
    reference: null,
    account: null,
    ...extra,
  }) as BankTx;

const nov: MonthLines = {
  source: "csv",
  importedAt: "2026-12-01T10:00:00Z",
  txs: [
    tx("a", "2026-11-03", "credit", 1200, "Studio Lumière", "Ventes", { reference: "F-2026-031" }),
    tx("b", "2026-11-05", "debit", 36, "Figma", "Logiciels / Abonnements", { vatAmount: 6 }),
    tx("c", "2026-11-07", "debit", 1800, "Apple Store", "Matériel"),
    tx("d", "2026-11-10", "debit", 650, "URSSAF", "Impôts et taxes / Cotisations sociales"),
    tx("e", "2026-11-12", "debit", 412.5, "DGFIP", "Impôts et taxes / Paiements de la TVA"),
    tx("f", "2026-11-15", "credit", 2000, "Camille Martin", "Apport Personnel", { reference: "Apport CCA" }),
    tx("g", "2026-11-20", "debit", 99, "Greffe", "Placements / Apport Capital", { reference: "Capital société B" }),
    tx("h", "2026-11-21", "credit", 12, "Figma", "Logiciels", { vatAmount: 2, note: "avoir | remboursement" }),
    tx("i", "2026-11-28", "debit", 3500, "Camille Martin", "Salaires"),
  ],
  choices: {
    a: { assignment: "revenue", vatRate: 0.2 },
    b: { assignment: "expense", vatRate: 0.2, category: "Logiciels" },
    c: { assignment: "expense", vatRate: 0.2, category: "Matériel", assetYears: 3 },
    d: { assignment: "exclude", vatRate: 0.2 },
    e: { assignment: "exclude", vatRate: 0.2 },
    f: { assignment: "exclude", vatRate: 0.2 },
    g: { assignment: "exclude", vatRate: 0.2, cash: "other" },
    h: { assignment: "expense", vatRate: 0.2, category: "Logiciels" },
    i: { assignment: "exclude", vatRate: 0.2, account: "6411" },
  },
  fill: {},
};

describe("PCG accounts", () => {
  it("suggests an account for each kind of line", () => {
    const got = nov.txs.map((t) => accountFor(t, nov.choices[t.id], classify(t).kind, "SARL"));
    expect(got).toEqual(["706", "6135", "2183", "646", "44551", "455", "261", "6135", "6411"]);
  });

  it("uses salaried accounts for an SAS", () => {
    const urssaf = nov.txs[3];
    expect(suggestAccount(urssaf, nov.choices.d, "urssaf", "SAS")).toBe("645");
    expect(suggestAccount(nov.txs[8], nov.choices.i, "salary", "SASU")).toBe("641");
    expect(suggestAccount(nov.txs[8], nov.choices.i, "salary", "EURL")).toBe("644");
  });

  it("checks numbers and names unknown sub-accounts after their parent", () => {
    expect(isAccount("6135")).toBe(true);
    expect(isAccount("9000")).toBe(false);
    expect(isAccount("6")).toBe(false);
    expect(accountLabel("613500")).toBe("Locations mobilières");
    expect(accountLabel("2")).toBe("Compte 2");
    // An invalid choice falls back to the suggestion.
    expect(accountFor(nov.txs[1], { ...nov.choices.b, account: "abc" }, "normal", "SARL")).toBe("6135");
  });

  it("splits a sale into bank, HT and TVA, balanced to the cent", () => {
    const e = lineEntry(tx("x", "2026-11-01", "credit", 100, "Client", null), { assignment: "revenue", vatRate: 0.2 }, "normal", "SARL");
    expect(e).toEqual([
      { account: "512", debit: 10000, credit: 0 },
      { account: "706", debit: 0, credit: 8333 },
      { account: "44571", debit: 0, credit: 1667 },
    ]);
  });
});

describe("FEC", () => {
  it("writes the 18 fields, balanced entries and the official name", () => {
    const ledger = buildLedger(
      [
        { year: 2026, month: 11, lines: nov },
        { year: 2026, month: 10, lines: null },
      ],
      "SARL",
    );
    expect(ledger.entries).toBe(9);
    expect(ledger.monthsWithoutLines).toEqual([{ year: 2026, month: 10 }]);
    // Every entry balances.
    const byNum = new Map<string, number>();
    for (const r of ledger.rows) byNum.set(r.num, (byNum.get(r.num) ?? 0) + r.debit - r.credit);
    expect([...byNum.values()].every((v) => v === 0)).toBe(true);
    // Equipment: TVA on assets.
    expect(ledger.rows.filter((r) => r.num === "BQ000003").map((r) => [r.account, r.debit, r.credit])).toEqual([
      ["512", 0, 180000],
      ["2183", 150000, 0],
      ["44562", 30000, 0],
    ]);
    // A supplier credit note reverses the expense.
    expect(ledger.rows.filter((r) => r.num === "BQ000008").map((r) => [r.account, r.debit, r.credit])).toEqual([
      ["512", 1200, 0],
      ["6135", 0, 1000],
      ["44566", 0, 200],
    ]);

    const text = fecFile(ledger);
    const lines = text.split("\r\n");
    expect(lines[0]).toBe(FEC_FIELDS.join("|"));
    expect(FEC_FIELDS).toHaveLength(18);
    expect(lines.at(-1)).toBe("");
    for (const l of lines.slice(1, -1)) expect(l.split("|")).toHaveLength(18);
    expect(lines[1]).toBe(
      "BQ|Banque|BQ000001|20261103|512|Banques|||BQ000001|20261103|Studio Lumière - F-2026-031|1200,00|0,00|||20261103||",
    );
    // No separator leaks from the bank's text.
    expect(text).toContain("Figma - avoir remboursement");
    expect(fecAmount(123456)).toBe("1234,56");
    expect(fecAmount(5)).toBe("0,05");
    expect(fecFileName("123 456 789", "2026-12-31")).toBe("123456789FEC20261231.txt");
    expect(fecFileName("123456789", "2026-12-31", 3)).toBe("123456789FEC20261231_03.txt");
  });

  it("numbers several bank accounts, the main one first", () => {
    const lines: MonthLines = {
      source: "api",
      importedAt: "2026-12-01T10:00:00Z",
      txs: [
        tx("1", "2026-11-02", "debit", 500, "Poche TVA", null, { account: "Compte principal", mainAccount: true, ownAccount: true }),
        tx("2", "2026-11-02", "credit", 500, "Compte principal", null, { account: "TVA", mainAccount: false, ownAccount: true }),
      ],
      choices: { "1": { assignment: "exclude", vatRate: 0.2 }, "2": { assignment: "exclude", vatRate: 0.2 } },
      fill: {},
    };
    const ledger = buildLedger([{ year: 2026, month: 11, lines }], "SARL");
    expect(ledger.balance.map((b) => [b.account, b.debit - b.credit])).toEqual([
      ["5121", -50000],
      ["5122", 50000],
      ["580", 0],
    ]);
  });

  it("covers a long first exercise from the business start", () => {
    expect(fecPeriod(2026, 0, "2025-09")).toEqual({ from: "2026-01", to: "2026-12" });
    expect(fecPeriod(2026, 2026, "2025-09")).toEqual({ from: "2025-09", to: "2026-12" });
  });
});

describe("accountant exports with accounts", () => {
  beforeEach(() => {
    closeDb();
    getDb(":memory:");
  });
  afterEach(() => closeDb());

  it("adds the accounts and the entries to the workbook", async () => {
    upsertEntry({ year: 2026, month: 11, ...DEFAULT_INPUT }, { lines: nov });
    upsertEntry({ year: 2026, month: 10, ...DEFAULT_INPUT });
    upsertEntry({ year: 2025, month: 12, ...DEFAULT_INPUT }, { lines: nov });
    const months = listLines("2026-01", "2026-12");
    expect(months.map((m) => [m.month, !!m.lines])).toEqual([
      [10, false],
      [11, true],
    ]);
    const buf = await accountantWorkbook(listEntries(), [], getSettings(), 2026, "fr", null, months);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as never);
    expect(wb.worksheets.map((w) => w.name).slice(-2)).toEqual(["Comptes (PCG)", "Écritures bancaires"]);
    const acc = wb.getWorksheet("Comptes (PCG)")!;
    expect(acc.getRow(2).values).toEqual([, "2183", "Matériel de bureau et matériel informatique", 1500, 0, 1500]);
    const last = acc.getRow(acc.rowCount).values as unknown[];
    expect(last[1]).toBe("Total");
    expect(last[3]).toBe(last[4]);
    expect(wb.getWorksheet("Écritures bancaires")!.rowCount).toBe(1 + 22);
  });
});

describe("FEC fixes and the month ZIP", () => {
  const oct: MonthLines = {
    source: "csv",
    importedAt: "2026-11-01T10:00:00Z",
    txs: [tx("o1", "2026-10-04", "credit", 600, "Maison Arlo", "Ventes")],
    choices: { o1: { assignment: "revenue", vatRate: 0.2 } },
    fill: {},
  };
  const months = [
    { year: 2026, month: 10, lines: oct },
    { year: 2026, month: 11, lines: nov },
  ];

  it("numbers a month as in its exercise", () => {
    const all = buildLedger(months, "SARL");
    const m = monthLedger(all, months, "2026-11");
    expect(m.entries).toBe(9);
    expect(m.entryList[0].num).toBe("BQ000002");
    expect(m.rows.every((r) => r.ym === "2026-11")).toBe(true);
    expect(m.monthsWithoutLines).toEqual([]);
  });

  it("pads accounts and writes Latin-9", () => {
    expect(padAccount("706", 6)).toBe("706000");
    expect(padAccount("44571", 6)).toBe("445710");
    expect(padAccount("44571", 0)).toBe("44571");
    expect(padAccount("6135000", 6)).toBe("6135000");
    expect(fecFile(buildLedger(months, "SARL"), 6)).toContain("|706000|Prestations de services|");
    expect([...latin9("é€œ’…→ž")]).toEqual([0xe9, 0xa4, 0xbd, 0x27, 0x2e, 0x2e, 0x2e, 0x2d, 0x3e, 0xb8]);
    expect([...latin9("Ł")]).toEqual([0x3f]);
  });

  it("builds a ZIP that unzips to the EBP layout", () => {
    const ledger = monthLedger(buildLedger(months, "SARL"), months, "2026-11");
    const pdfBytes = new TextEncoder().encode("%PDF-1.7 fake");
    const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const bytes = monthZip({
      ledger,
      accountLength: 6,
      pdf: { name: "Atelier - Releve novembre 2026.pdf", bytes: pdfBytes },
      receipts: {
        problem: null,
        byLine: {
          b: { status: "attached", files: [{ id: "1", name: "figma.pdf", type: "application/pdf", bytes: pdfBytes }], failed: 0 },
          c: {
            status: "attached",
            files: [
              { id: "2", name: "a.pdf", type: "application/pdf", bytes: pdfBytes },
              { id: "3", name: "photo", type: "image/jpeg", bytes: jpg },
            ],
            failed: 0,
          },
          d: { status: "missing", files: [], failed: 0 },
        },
      },
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ventil-zip-"));
    fs.writeFileSync(path.join(dir, "m.zip"), bytes);
    const list = execFileSync("python3", [
      "-c",
      "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print('\\n'.join(z.namelist()))",
      path.join(dir, "m.zip"),
    ])
      .toString()
      .trim()
      .split("\n");
    expect(list).toEqual([
      "FEC.txt",
      "pieces_jointes/BQ000003_figma.pdf",
      "pieces_jointes/BQ000004_a.pdf",
      "pieces_jointes/BQ000004_2_photo.jpg",
      "ecritures.csv",
      "Atelier - Releve novembre 2026.pdf",
    ]);
    const csv = execFileSync("python3", [
      "-c",
      "import zipfile,sys; print(zipfile.ZipFile(sys.argv[1]).read('ecritures.csv').decode('utf-8-sig'))",
      path.join(dir, "m.zip"),
    ]).toString();
    const rows = csv.trim().split(/\r?\n/);
    expect(rows[0]).toBe(
      "Date;Journal;Compte;Compte_Auxiliaire;Numero_Piece;Libelle;Debit;Credit;Fichier_Justificatif;Statut_Justificatif",
    );
    expect(rows).toContain("07/11/2026;BQ;512000;;BQ000004;Apple Store;0,00;1800,00;BQ000004_a.pdf,BQ000004_2_photo.jpg;joint");
    expect(rows).toContain("07/11/2026;BQ;218300;;BQ000004;Apple Store;1500,00;0,00;BQ000004_a.pdf,BQ000004_2_photo.jpg;joint");
    expect(rows).toContain("10/11/2026;BQ;646000;;BQ000005;URSSAF;650,00;0,00;;manquant");
    // Balanced per piece.
    const sums = new Map<string, number>();
    for (const r of rows.slice(1)) {
      const c = r.split(";");
      const n = (x: string) => Math.round(Number(x.replace(",", ".")) * 100);
      sums.set(c[4], (sums.get(c[4]) ?? 0) + n(c[6]) - n(c[7]));
    }
    expect([...sums.values()].every((v) => v === 0)).toBe(true);
    fs.rmSync(dir, { recursive: true });
  });
});

describe("receipt names in the ZIP", () => {
  it("keeps the entry number and a safe version of Qonto's name", async () => {
    const { zipReceiptName } = await import("./receipt-names");
    const pdf = new TextEncoder().encode("%PDF-1.7");
    expect(zipReceiptName("BQ000012", 0, { name: "Facture Figma — novembre 2026.pdf", bytes: pdf })).toBe(
      "BQ000012_Facture-Figma-novembre-2026.pdf",
    );
    expect(zipReceiptName("BQ000012", 1, { name: "IMG 1234.HEIC", bytes: Uint8Array.from([1, 2]) })).toBe("BQ000012_2_IMG-1234.heic");
    expect(zipReceiptName("BQ000012", 0, { name: "été.pdf", bytes: pdf })).toBe("BQ000012_ete.pdf");
    expect(zipReceiptName("BQ000012", 0, { name: "a".repeat(120) + ".pdf", bytes: pdf }).length).toBeLessThanOrEqual(50);
    expect(zipReceiptName("BQ000012", 0, { name: "%%%.pdf", bytes: pdf })).toBe("BQ000012.pdf");
  });
});

describe("statements in the ZIP", () => {
  it("adds them and points lines without a receipt to their account's statement", async () => {
    const ledger = monthLedger(
      buildLedger([{ year: 2026, month: 11, lines: nov }], "SARL"),
      [{ year: 2026, month: 11, lines: nov }],
      "2026-11",
    );
    const pdf = new TextEncoder().encode("%PDF-1.7");
    const bytes = monthZip({
      ledger,
      accountLength: 0,
      pdf: { name: "m.pdf", bytes: pdf },
      receipts: {
        problem: null,
        byLine: { b: { status: "attached", files: [{ id: "1", name: "figma.pdf", type: "application/pdf", bytes: pdf }], failed: 0 } },
      },
      statements: {
        problem: null,
        files: [
          { account: "TVA", main: false, bytes: pdf },
          { account: "Compte principal", main: true, bytes: pdf },
        ],
      },
      ym: "2026-11",
      txAccount: { e: "TVA" },
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ventil-zip-"));
    fs.writeFileSync(path.join(dir, "m.zip"), bytes);
    const out = execFileSync("python3", [
      "-c",
      "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print('\\n'.join(z.namelist())); print(z.read('ecritures.csv').decode('utf-8-sig'))",
      path.join(dir, "m.zip"),
    ]).toString();
    fs.rmSync(dir, { recursive: true });
    expect(out).toContain("pieces_jointes/BQ_2026-11_RELEVE.pdf");
    expect(out).toContain("pieces_jointes/BQ_2026-11_RELEVE_TVA.pdf");
    // Figma keeps its own receipt; URSSAF (no receipt) gets the main statement, the TVA payment its pocket's.
    expect(out).toContain(";BQ000002;Figma;30,00;0,00;BQ000002_figma.pdf;joint");
    expect(out).toContain(";BQ000004;URSSAF;650,00;0,00;BQ_2026-11_RELEVE.pdf;inconnu (relevé)");
    expect(out).toContain(";BQ000005;DGFIP;412,50;0,00;BQ_2026-11_RELEVE_TVA.pdf;inconnu (relevé)");
  });
});
