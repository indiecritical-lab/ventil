import fs from "node:fs";
import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { accountantPdf } from "./accountant-pdf";
import { closeDb, getDb, getSettings, listEntries, upsertEntry } from "../server/db";
import { DEFAULT_INPUT } from "../pockets";

beforeEach(() => {
  closeDb();
  getDb(":memory:");
});
afterEach(() => closeDb());

describe("accountantPdf", () => {
  it("writes a multi-page PDF in both languages", async () => {
    for (let m = 1; m <= 12; m++) {
      upsertEntry(
        {
          year: 2026,
          month: m,
          ...DEFAULT_INPUT,
          ccaIn: m === 2 ? 3000 : 0,
          categories: { software: 600, travel: 450, meals: 250, fees: 300 },
          ...(m === 3 ? { assets: [{ label: "MacBook Pro 14 pouces — écran Liquid Retina", amountHt: 1500, years: 3 }] } : {}),
        },
        { note: m === 5 ? "Mois avec une note un peu longue pour vérifier la coupure du texte" : null },
      );
    }
    const invoices = [
      {
        id: 1,
        client: "Studio Lumière & Fils",
        number: "F-2026-031",
        amountTtc: 14400,
        issuedOn: "2026-11-02",
        dueOn: "2026-12-02",
        paidOn: null,
        note: "Acompte n°2",
      },
    ];
    for (const lang of ["fr", "en"] as const) {
      const bytes = await accountantPdf(listEntries(), invoices, getSettings(), 2026, lang);
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
      if (process.env.PDF_OUT) fs.writeFileSync(`${process.env.PDF_OUT}-${lang}.pdf`, bytes);
    }
  });
});
