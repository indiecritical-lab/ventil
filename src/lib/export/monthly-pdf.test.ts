import fs from "node:fs";
import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BankTx, MonthLines } from "../bank/transactions";
import { closeDb, getDb, getEntry, getSettings, listEntries, upsertEntry } from "../server/db";
import { monthlyData, monthlyPdf, snapRate } from "./monthly-pdf";

beforeEach(() => {
  closeDb();
  getDb(":memory:");
});
afterEach(() => closeDb());

const tx = (
  id: string,
  side: "credit" | "debit",
  amount: number,
  counterparty: string,
  category: string | null,
  vatAmount: number | null = null,
): BankTx =>
  ({
    id,
    date: `2026-11-${id.padStart(2, "0")}`,
    side,
    amount,
    counterparty,
    category,
    method: "transfer",
    vatAmount,
    note: null,
    reference: null,
    account: null,
    ownAccount: false,
  }) as BankTx;

const lines: MonthLines = {
  source: "csv",
  importedAt: "2026-12-10T17:00:00Z",
  txs: [
    tx("2", "credit", 1200, "Client SAS", "Ventes"),
    tx("3", "debit", 1200, "Boutique matériel", "Matériel", 200),
    tx("4", "debit", 110, "Restaurant", "Repas", 10),
    tx("5", "credit", 2000, "Jean Dupont", "Apport Personnel"),
    tx("6", "debit", 300, "URSSAF", "Impôts et taxes / Cotisations sociales"),
  ],
  choices: {
    "2": { assignment: "revenue", vatRate: 0.2 },
    "3": { assignment: "expense", vatRate: 0.2, category: "Matériel", assetYears: 3 },
    "4": { assignment: "expense", vatRate: 0.1, category: "Repas" },
    "5": { assignment: "exclude", vatRate: 0.2 },
    "6": { assignment: "exclude", vatRate: 0.2 },
  },
  fill: {},
};

describe("monthly accountant PDF", () => {
  it("snaps effective rates to French rates", () => {
    expect(snapRate(0.2001)).toBe(0.2);
    expect(snapRate(0.0549)).toBe(0.055);
    expect(snapRate(0.13)).toBe(0.13);
  });

  it("lists the lines, TVA by rate and the pockets", async () => {
    upsertEntry(
      {
        year: 2026,
        month: 11,
        revenue: 1200,
        revenueBasis: "TTC",
        expenses: 1210,
        expensesBasis: "TTC",
        expensesTvaRate: 0.19,
        netRemuneration: 0,
        urssafDebitPaid: 300,
        ccaIn: 2000,
        assets: [{ label: "Boutique matériel", amountHt: 1000, years: 3 }],
        categories: { Matériel: 1000, Repas: 100 },
      },
      { lines, note: "Facture matériel jointe" },
    );
    const e = getEntry(2026, 11)!;
    const f = monthlyData(e, lines, listEntries(), getSettings(), "fr", "2026-12-10");
    expect(f.title).toBe("Relevé mensuel · Novembre 2026");
    expect(f.lines.rows).toHaveLength(5);
    const treat = f.lines.rows.map((r) => r[2]);
    expect(treat).toEqual(["Recette", "Immobilisation (3 ans)", "Charge", "Apport en compte courant", "URSSAF payée"]);
    expect(f.lines.rows[1].slice(5, 8)).toEqual([-1200, -200, -1000]);
    // PCG accounts: sale, equipment, meal, current account, TNS contributions.
    expect(f.lines.rows.map((r) => r[4])).toEqual(["706", "2183", "6257", "455", "646"]);
    // 20 % (sale + equipment) and 10 % (meal), then the month's total.
    expect(f.tva.rows.map((r) => r[0])).toEqual(["20 %", "10 %", "Total"]);
    expect(f.tva.rows[0].slice(1)).toEqual([1000, 200, 1000, 200]);
    expect(f.tva.rows[1].slice(1)).toEqual([0, 0, 100, 10]);
    expect(f.assets.rows[0][4]).toBeCloseTo(27.78, 2);
    expect(f.cca.rows.map((r) => r[1])).toEqual([0, 2000, 0, 2000]);
    expect(f.pockets.rows[1][2]).toBe(300);
    for (const lang of ["fr", "en"] as const) {
      const bytes = await monthlyPdf(e, lines, listEntries(), getSettings(), lang);
      expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(2);
      if (process.env.PDF_OUT) fs.writeFileSync(`${process.env.PDF_OUT}-month-${lang}.pdf`, bytes);
    }
  });

  it("works without imported lines", async () => {
    upsertEntry({ year: 2026, month: 10, revenue: 5000, revenueBasis: "TTC", expenses: 600, expensesBasis: "TTC", netRemuneration: 1000 });
    const e = getEntry(2026, 10)!;
    const f = monthlyData(e, null, listEntries(), getSettings(), "en", "2026-12-10");
    expect(f.lines.rows).toHaveLength(0);
    expect(f.tva.rows).toHaveLength(1);
    expect(f.tvaNote).toBeNull();
    const bytes = await monthlyPdf(e, null, listEntries(), getSettings(), "en");
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(1);
  });
});
