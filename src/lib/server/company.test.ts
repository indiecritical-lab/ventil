import fs from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { accountantPdf } from "../export/accountant-pdf";
import { attachment, fileSafe, getCompany, getLogo, hasLogo, parseCompany, saveCompany, saveLogo } from "./company";
import { closeDb, getDb, getEntry, getSettings, listEntries, upsertEntry } from "./db";
import { monthlyPdf } from "../export/monthly-pdf";
import { DEFAULT_INPUT } from "../pockets";

const logo = new Uint8Array(fs.readFileSync(path.join(__dirname, "..", "__fixtures__", "logo.png")));

beforeEach(() => {
  closeDb();
  getDb(":memory:");
});
afterEach(() => closeDb());

describe("company", () => {
  it("validates and stores the text fields", () => {
    expect(getCompany()).toEqual({ name: "", siren: "", address: "", brandColor: "#017363", brandLight: "#7fd1c2" });
    expect(parseCompany({ siren: "12A" })).toMatch(/digits/);
    const c = parseCompany({ name: "  Atelier Lumen  ", siren: "912 345 678", address: "12 rue des Lilas\r\n75011 Paris" });
    expect(c).toEqual({
      name: "Atelier Lumen",
      siren: "912 345 678",
      address: "12 rue des Lilas\n75011 Paris",
      brandColor: "#017363",
      brandLight: "#7fd1c2",
    });
    saveCompany(c as never);
    expect(getCompany().name).toBe("Atelier Lumen");
  });

  it("keeps a PNG or JPEG logo only", () => {
    saveLogo(new Uint8Array([1, 2, 3]));
    expect(hasLogo()).toBe(false);
    saveLogo(logo);
    expect(getLogo()?.type).toBe("image/png");
    saveLogo(null);
    expect(getLogo()).toBeNull();
  });

  it("makes safe file names", () => {
    expect(fileSafe(' Atelier: Lumen / "Studio" ')).toBe("Atelier Lumen Studio");
    expect(fileSafe("...")).toBe("");
    expect(attachment("Café SARL - Relevé novembre 2026.pdf")).toBe(`attachment; filename="Cafe SARL - Releve novembre 2026.pdf"`);
  });

  it("puts the company on both PDFs", async () => {
    upsertEntry({ year: 2026, month: 11, ...DEFAULT_INPUT });
    const company = {
      name: "Atelier Lumen SARL",
      siren: "912 345 678",
      address: "12 rue des Lilas\n75011 Paris",
      logo: { bytes: logo, type: "image/png" as const },
    };
    const m = await monthlyPdf(getEntry(2026, 11)!, null, listEntries(), getSettings(), "fr", null, company);
    const y = await accountantPdf(listEntries(), [], getSettings(), 2026, "fr", company);
    expect((await PDFDocument.load(m)).getAuthor()).toBe("Atelier Lumen SARL");
    expect((await PDFDocument.load(y)).getPageCount()).toBeGreaterThan(1);
    if (process.env.PDF_OUT) {
      fs.writeFileSync(`${process.env.PDF_OUT}-company-month.pdf`, m);
      fs.writeFileSync(`${process.env.PDF_OUT}-company-year.pdf`, y);
    }
  });
});
