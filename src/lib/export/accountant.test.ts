import ExcelJS from "exceljs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { accountantWorkbook } from "./accountant";
import { closeDb, getDb, getSettings, listEntries, upsertEntry } from "../server/db";
import { DEFAULT_INPUT } from "../pockets";

beforeEach(() => {
  closeDb();
  getDb(":memory:");
});
afterEach(() => closeDb());

describe("accountantWorkbook", () => {
  it("writes the year's sheets with totals", async () => {
    upsertEntry({
      year: 2026,
      month: 10,
      ...DEFAULT_INPUT,
      categories: { software: 1000 },
      assets: [{ label: "Laptop", amountHt: 1200, years: 3 }],
    });
    upsertEntry({ year: 2026, month: 11, ...DEFAULT_INPUT });
    upsertEntry({ year: 2025, month: 12, ...DEFAULT_INPUT });
    const buf = await accountantWorkbook(
      listEntries(),
      [{ id: 1, client: "A", number: null, amountTtc: 600, issuedOn: "2026-11-02", dueOn: "2026-12-02", paidOn: null, note: null }],
      getSettings(),
      2026,
      "fr",
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as never);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Synthèse",
      "Mois",
      "Charges par catégorie",
      "Immobilisations",
      "Compte courant",
      "Factures",
      "Comptes (PCG)",
      "Écritures bancaires",
    ]);
    const summary = wb.getWorksheet("Synthèse")!;
    expect(summary.getRow(7).values).toEqual([, "Chiffre d'affaires HT", 20_000]);
    const months = wb.getWorksheet("Mois")!;
    expect(months.rowCount).toBe(4);
    expect((months.getRow(4).getCell(2).value as { formula: string }).formula).toBe("SUM(B2:B3)");
    expect(wb.getWorksheet("Immobilisations")!.getRow(2).getCell(5).value).toBe(100);
    expect(wb.getWorksheet("Factures")!.getRow(2).getCell(1).value).toBe("A");
  });
});
