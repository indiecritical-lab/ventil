import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BankTx, MonthLines } from "./transactions";
import {
  MANUAL_MAX_BYTES,
  MANUAL_MAX_PER_LINE,
  ManualReceiptError,
  addManual,
  listManual,
  readManual,
  removeManual,
} from "./manual-receipts";
import { monthReceipts } from "./receipts";
import { monthZip } from "../export/month-zip";
import type { Ledger } from "../export/fec";

const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const TEXT = new TextEncoder().encode("hello");

const tx = (id: string, amount: number): BankTx =>
  ({
    id,
    date: "2026-11-05",
    side: "debit",
    amount,
    counterparty: `Fournisseur ${id}`,
    category: null,
    method: "card",
    vatAmount: null,
    note: null,
    reference: null,
    account: null,
  }) as BankTx;

const lines: MonthLines = {
  source: "csv",
  importedAt: "2026-12-01T10:00:00Z",
  txs: [tx("csv-2", 120), tx("csv-3", 40)],
  choices: {
    "csv-2": { assignment: "expense", vatRate: 0.2 },
    "csv-3": { assignment: "expense", vatRate: 0.2 },
  },
  fill: {},
} as unknown as MonthLines;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ventil-manual-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof ManualReceiptError ? e.code : "other";
  }
  return null;
};

describe("manual receipts", () => {
  it("keeps, lists, reads and removes a line's files per month", () => {
    const a = addManual(dir, 2026, 11, "csv-2", "Facture Figma.pdf", PDF);
    const b = addManual(dir, 2026, 11, "csv-2", "C:\\Users\\me\\photo.png", PNG);
    expect(a).toMatchObject({ name: "Facture Figma.pdf", type: "application/pdf", size: PDF.length });
    expect(b.name).toBe("photo.png");
    expect(listManual(dir, 2026, 11)["csv-2"].map((f) => f.id)).toEqual([a.id, b.id]);
    expect(listManual(dir, 2026, 12)).toEqual({});
    expect(readManual(dir, 2026, 11, a.id)?.bytes).toEqual(PDF);
    // Another month's index does not give access to the file.
    expect(readManual(dir, 2026, 12, a.id)).toBeNull();

    removeManual(dir, 2026, 11, "csv-2", a.id);
    expect(listManual(dir, 2026, 11)["csv-2"].map((f) => f.id)).toEqual([b.id]);
    expect(fs.existsSync(path.join(dir, "manual", a.id))).toBe(false);
    removeManual(dir, 2026, 11, "csv-2", b.id);
    expect(listManual(dir, 2026, 11)).toEqual({});
  });

  it("refuses other formats, empty or oversized files, bad ids and too many files", () => {
    expect(code(() => addManual(dir, 2026, 11, "csv-2", "notes.txt", TEXT))).toBe("format");
    expect(code(() => addManual(dir, 2026, 11, "csv-2", "x.pdf", new Uint8Array()))).toBe("empty");
    const big = new Uint8Array(MANUAL_MAX_BYTES + 1);
    big.set(PDF);
    expect(code(() => addManual(dir, 2026, 11, "csv-2", "big.pdf", big))).toBe("too_large");
    expect(code(() => addManual(dir, 2026, 11, "../etc", "x.pdf", PDF))).toBe(null); // a line id is only a key
    expect(code(() => addManual(dir, 2026, 11, "", "x.pdf", PDF))).toBe("line");
    expect(code(() => addManual(dir, 2026, 11, "a b", "x.pdf", PDF))).toBe("line");
    for (let i = 0; i < MANUAL_MAX_PER_LINE; i++) addManual(dir, 2026, 11, "csv-3", `f${i}.pdf`, PDF);
    expect(code(() => addManual(dir, 2026, 11, "csv-3", "one-more.pdf", PDF))).toBe("too_many");
    expect(code(() => removeManual(dir, 2026, 11, "csv-3", "../../ventil.db"))).toBe("not_found");
    expect(readManual(dir, 2026, 11, "../../ventil.db")).toBeNull();
    // Files are only ever written inside manual/, under random names.
    expect(fs.readdirSync(dir)).toEqual(["manual"]);
  });

  it("goes into the month receipts without Qonto, and the other lines show as missing", async () => {
    const a = addManual(dir, 2026, 11, "csv-2", "Facture.pdf", PDF);
    const r = await monthReceipts(2026, 11, lines, { dir, enabled: false });
    expect(r.problem).toBeNull();
    expect(r.byLine["csv-2"].status).toBe("attached");
    expect(r.byLine["csv-2"].files.map((f) => [f.id, f.name])).toEqual([[a.id, "Facture.pdf"]]);
    expect(r.byLine["csv-3"].status).toBe("missing");
  });

  it("without any receipt and without Qonto, still says Qonto is not configured", async () => {
    const r = await monthReceipts(2026, 11, lines, { dir, enabled: false });
    expect(r.problem).toBe("disabled");
  });

  it("puts hand-added files in the month ZIP under their entry number", async () => {
    addManual(dir, 2026, 11, "csv-2", "Facture Figma.pdf", PDF);
    const receipts = await monthReceipts(2026, 11, lines, { dir, enabled: false });
    const ledger = {
      rows: [],
      entryList: [
        { txId: "csv-2", num: "BQ000001" },
        { txId: "csv-3", num: "BQ000002" },
      ],
    } as unknown as Ledger;
    const zip = monthZip({ ledger, accountLength: 0, pdf: { name: "m.pdf", bytes: PDF }, receipts });
    const text = new TextDecoder("latin1").decode(zip);
    expect(text).toContain("pieces_jointes/BQ000001_Facture-Figma.pdf");
  });
});
