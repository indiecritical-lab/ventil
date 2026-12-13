import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BankTx, MonthLines } from "./transactions";
import { closeDb, getDb, getEntry, getSettings, listEntries, upsertEntry } from "../server/db";
import { monthlyData, monthlyPdf } from "../export/monthly-pdf";
import { jpegOrientation, receiptKind } from "../export/receipt-image";
import type { QontoMonth } from "./qonto";
import { monthReceipts } from "./receipts";

const fixture = (name: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "..", "__fixtures__", name)));
const tx = (id: string, side: "credit" | "debit", amount: number, counterparty: string, extra: Partial<BankTx> = {}): BankTx =>
  ({
    id,
    date: `2026-11-0${id}`,
    side,
    amount,
    counterparty,
    category: null,
    method: "card",
    vatAmount: null,
    note: null,
    reference: null,
    account: null,
    ...extra,
  }) as BankTx;

let dir: string;
let receiptPdf: Uint8Array;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ventil-receipts-"));
  const d = await PDFDocument.create();
  d.addPage([300, 400]);
  d.addPage([300, 400]);
  receiptPdf = await d.save();
  closeDb();
  getDb(":memory:");
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  closeDb();
});

// Saved lines from a CSV import: ids are Qonto's short transaction ids, no receipt info.
const lines: MonthLines = {
  source: "csv",
  importedAt: "2026-12-10T17:00:00Z",
  txs: [
    tx("1", "debit", 120, "Boutique"),
    tx("2", "debit", 60, "Resto"),
    tx("3", "debit", 30, "Taxi"),
    tx("4", "credit", 900, "Client"),
    tx("5", "debit", 10, "Perdu SA"),
  ],
  choices: {
    "1": { assignment: "expense", vatRate: 0.2, category: "Matériel" },
    "2": { assignment: "expense", vatRate: 0.1, category: "Repas" },
    "3": { assignment: "expense", vatRate: 0.1 },
    "4": { assignment: "revenue", vatRate: 0.2 },
    "5": { assignment: "expense", vatRate: 0.2 },
  },
  fill: {},
};

const qonto: QontoMonth = {
  accounts: [],
  transactions: [
    tx("1", "debit", 120, "Boutique", {
      id: "uuid-1",
      receipts: [
        { id: "att-a", name: "facture.pdf", type: "application/pdf" },
        { id: "att-b", name: "photo.jpg", type: "image/jpeg" },
      ],
    }),
    tx("2", "debit", 60, "Resto", { id: "uuid-2", receipts: [{ id: "att-c", name: "ticket.png", type: "image/png" }] }),
    tx("3", "debit", 30, "Taxi", { id: "uuid-3" }),
    tx("4", "credit", 900, "Client", { id: "uuid-4", receipts: [{ id: "att-d", name: "scan.heic", type: "image/heic" }] }),
    tx("5", "debit", 10, "Perdu SA", { id: "uuid-5", receiptLost: true }),
  ],
  files: {
    "att-a": { url: "https://files.example/a", name: "facture.pdf", type: "application/pdf" },
    "att-b": { url: "https://files.example/b", name: "photo.jpg", type: "image/jpeg" },
    "att-c": { url: "https://files.example/c", name: "ticket.png", type: "image/png" },
    "att-d": { url: "https://files.example/d", name: "scan.heic", type: "image/heic" },
  },
  refs: { "1": "uuid-1", "2": "uuid-2", "3": "uuid-3", "4": "uuid-4", "5": "uuid-5" },
};

function mockDownloads() {
  const bodies: Record<string, Uint8Array> = {
    "https://files.example/a": receiptPdf,
    "https://files.example/b": fixture("receipt-rot6.jpg"),
    "https://files.example/c": fixture("receipt.png"),
    "https://files.example/d": new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]),
  };
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url) => new Response(bodies[String(url)] as BodyInit, { status: bodies[String(url)] ? 200 : 404 }));
}

describe("receipts", () => {
  it("reads file kinds and JPEG orientation", () => {
    expect(receiptKind(fixture("receipt-rot6.jpg"))).toBe("jpg");
    expect(receiptKind(fixture("receipt.png"))).toBe("png");
    expect(receiptKind(receiptPdf)).toBe("pdf");
    expect(jpegOrientation(fixture("receipt-rot6.jpg"))).toBe(6);
  });

  it("downloads once, then answers from disk without calling Qonto", async () => {
    const fetchSpy = mockDownloads();
    const load = vi.fn(async () => qonto);
    const r1 = await monthReceipts(2026, 11, lines, { dir, load, enabled: true, now: 0 });
    expect(load).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(r1.problem).toBeNull();
    expect(r1.byLine["1"].files.map((f) => f.name)).toEqual(["facture.pdf", "photo.jpg"]);
    expect(r1.byLine["3"].status).toBe("missing");
    expect(r1.byLine["5"].status).toBe("lost");

    // Within 10 minutes: the saved index is enough, no listing and no download.
    const r2 = await monthReceipts(2026, 11, lines, { dir, load, enabled: true, now: 60_000 });
    expect(load).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(r2.byLine["2"].files).toHaveLength(1);

    // API-imported lines that carry their receipt ids, all on disk: no listing even later.
    const apiLines: MonthLines = {
      ...lines,
      source: "api",
      txs: [qonto.transactions[0], qonto.transactions[1]],
      choices: { "uuid-1": lines.choices["1"], "uuid-2": lines.choices["2"] },
    };
    await monthReceipts(2026, 11, apiLines, { dir, load, enabled: true, now: 3_600_000 });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("reports Qonto problems instead of failing", async () => {
    const off = await monthReceipts(2026, 11, lines, { dir, enabled: false });
    expect(off.problem).toBe("disabled");
    expect(off.byLine["1"].status).toBe("unknown");
    const err = await monthReceipts(2026, 11, lines, {
      dir,
      enabled: true,
      load: async () => {
        throw new Error("429");
      },
    });
    expect(err.problem).toBe("error");
  });

  it("lists receipts in the lines and appends them to the PDF", async () => {
    mockDownloads();
    upsertEntry(
      { year: 2026, month: 11, revenue: 900, revenueBasis: "TTC", expenses: 220, expensesBasis: "TTC", netRemuneration: 0 },
      { lines },
    );
    const e = getEntry(2026, 11)!;
    const rec = await monthReceipts(2026, 11, lines, { dir, load: async () => qonto, enabled: true, now: 0 });
    const f = monthlyData(e, lines, listEntries(), getSettings(), "fr", "2026-12-10", rec);
    const col = f.lines.head.indexOf("Justif.");
    expect(f.lines.rows.map((r) => r[col])).toEqual(["J1, J2", "J3", "Manquant", "J4", "Perdu"]);
    expect(f.receipts!.rows.map((r) => r[6])).toEqual([
      "Oui, en annexe",
      "Oui, en annexe",
      "Oui, en annexe",
      "Non (image/heic) : à joindre à part",
    ]);
    expect(f.appendix).toHaveLength(3);
    expect(f.intro.at(-1)).toBe("Justificatifs Qonto : 3 joints en annexe, 1 manquant.");

    const plain = await PDFDocument.load(await monthlyPdf(e, lines, listEntries(), getSettings(), "fr"));
    const bytes = await monthlyPdf(e, lines, listEntries(), getSettings(), "fr", rec);
    const withReceipts = await PDFDocument.load(bytes);
    // 2 pages of the receipt PDF + the JPEG + the PNG.
    expect(withReceipts.getPageCount()).toBeGreaterThanOrEqual(plain.getPageCount() + 4);
    if (process.env.PDF_OUT) fs.writeFileSync(`${process.env.PDF_OUT}-receipts.pdf`, bytes);

    // Qonto's statement goes after the receipts, with its own caption and an intro line.
    const st = await PDFDocument.create();
    st.addPage();
    st.addPage();
    const statements = { files: [{ account: "Compte principal", main: true, bytes: await st.save() }], problem: null };
    const fs2 = monthlyData(e, lines, listEntries(), getSettings(), "fr", "2026-12-10", rec, undefined, {}, statements);
    expect(fs2.intro.at(-1)).toBe("Relevé bancaire Qonto du mois joint en annexe, après les justificatifs.");
    const withStatement = await PDFDocument.load(await monthlyPdf(e, lines, listEntries(), getSettings(), "fr", rec, null, {}, statements));
    expect(withStatement.getPageCount()).toBe(withReceipts.getPageCount() + 2);
    const denied = monthlyData(
      e,
      lines,
      listEntries(),
      getSettings(),
      "fr",
      "2026-12-10",
      rec,
      undefined,
      {},
      { files: [], problem: "denied" },
    );
    expect(denied.intro.at(-1)).toBe("Relevé bancaire non joint : la clé API Qonto n'a pas accès aux relevés.");
    const notOver = monthlyData(
      e,
      lines,
      listEntries(),
      getSettings(),
      "fr",
      "2026-12-10",
      rec,
      undefined,
      {},
      { files: [], problem: "notOver" },
    );
    expect(notOver.intro).toEqual(f.intro);
  });
});
