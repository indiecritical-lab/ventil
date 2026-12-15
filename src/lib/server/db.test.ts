import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AssetsExceedError,
  CcaOverdrawnError,
  closeDb,
  deleteEntry,
  getDb,
  getSettings,
  listEntries,
  saveSettings,
  upsertEntry,
} from "./db";
import { DEFAULT_INPUT, DEFAULT_SETTINGS } from "../pockets";

beforeEach(() => {
  closeDb();
  getDb(":memory:");
});
afterEach(() => closeDb());

describe("settings", () => {
  it("returns defaults, then saved values", () => {
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
    saveSettings({ urssafRate: 0.3, cfeExempt: true });
    expect(getSettings()).toMatchObject({ urssafRate: 0.3, cfeExempt: true, tvaRate: 0.2 });
  });

  it("merges pocket objects key by key", () => {
    saveSettings({ pocketOpening: { tva: 10, urssaf: 0, isCfe: 0 } });
    saveSettings({ pocketOpening: { urssaf: 20 } } as never);
    expect(getSettings().pocketOpening).toEqual({ tva: 10, urssaf: 20, isCfe: 0 });
  });
});

describe("entries", () => {
  it("upserts by year+month and computes results", () => {
    const e = upsertEntry({ year: 2026, month: 3, ...DEFAULT_INPUT });
    expect(e.tvaPocket).toBe(1_600);
    expect(e.isCfePocket).toBe(538.75);
    upsertEntry({ year: 2026, month: 3, ...DEFAULT_INPUT, netRemuneration: 4_000 });
    expect(listEntries()).toHaveLength(1);
    expect(listEntries()[0].urssafPocket).toBe(1_800);
  });

  it("keeps the real moves to the pockets, unset when unknown", () => {
    upsertEntry({ year: 2026, month: 4, ...DEFAULT_INPUT, mainToPockets: -120.5 });
    upsertEntry({ year: 2026, month: 5, ...DEFAULT_INPUT });
    expect(listEntries().find((e) => e.month === 4)!.input.mainToPockets).toBe(-120.5);
    expect(listEntries().find((e) => e.month === 5)!.input.mainToPockets).toBeUndefined();
  });

  it("keeps the taxes the main account paid itself", () => {
    upsertEntry({ year: 2026, month: 6, ...DEFAULT_INPUT, tvaPaid: 400, paidFromMain: { tva: 400 } });
    expect(listEntries().find((e) => e.month === 6)!.input.paidFromMain).toEqual({ tva: 400 });
    upsertEntry({ year: 2026, month: 7, ...DEFAULT_INPUT });
    expect(listEntries().find((e) => e.month === 7)!.input.paidFromMain).toBeUndefined();
  });

  it("chains the IS threshold across months and refreshes later months on edit", () => {
    const big = { ...DEFAULT_INPUT, revenue: 60_000 }; // IS base 42,925
    upsertEntry({ year: 2026, month: 1, ...big });
    const feb = upsertEntry({ year: 2026, month: 2, ...DEFAULT_INPUT });
    expect(feb.priorProfitYtd).toBe(42_925);
    expect(feb.isAmount).toBe(731.25); // all at 25%
    expect(listEntries(2026)[1].priorProfitYtd).toBe(42_925);

    deleteEntry(2026, 1);
    const row = getDb().prepare("SELECT is_amount FROM entries WHERE month = 2").get() as { is_amount: number };
    expect(row.is_amount).toBe(438.75);
  });

  it("stores tax payments", () => {
    upsertEntry({ year: 2026, month: 4, ...DEFAULT_INPUT, tvaPaid: 1234.5, isCfePaid: 99 });
    const e = listEntries()[0];
    expect(e).toMatchObject({ tvaPaid: 1234.5, isCfePaid: 99 });
    expect(e.input).toMatchObject({ tvaPaid: 1234.5, isCfePaid: 99 });
  });

  it("keeps each month's settings snapshot", () => {
    upsertEntry({ year: 2026, month: 1, ...DEFAULT_INPUT });
    saveSettings({ urssafRate: 0.3 });
    upsertEntry({ year: 2026, month: 2, ...DEFAULT_INPUT });
    const [jan, feb] = listEntries(2026);
    expect(jan.urssafPocket).toBe(1_575);
    expect(feb.urssafPocket).toBe(1_050);
  });
});

describe("URSSAF minimum floor across saved months", () => {
  it("chains year to date and refreshes later months when an earlier one changes", () => {
    const zero = { ...DEFAULT_INPUT, netRemuneration: 0 };
    upsertEntry({ year: 2026, month: 1, ...DEFAULT_INPUT }); // 1,575 € from pay
    const feb = upsertEntry({ year: 2026, month: 2, ...zero });
    expect(feb.urssafPocket).toBe(0); // January already covers 2/12 of the minimum
    expect(feb.urssafPriorYtd).toBe(1_575);

    upsertEntry({ year: 2026, month: 1, ...zero });
    const [jan, feb2] = listEntries(2026);
    expect(jan.urssafPocket).toBe(104.58);
    expect(feb2.urssafPocket).toBe(104.59);
    const row = getDb().prepare("SELECT urssaf_pocket FROM entries WHERE month = 2").get() as { urssaf_pocket: number };
    expect(row.urssaf_pocket).toBe(104.59);
  });

  it("starts again each calendar year", () => {
    upsertEntry({ year: 2025, month: 12, ...DEFAULT_INPUT });
    const jan = upsertEntry({ year: 2026, month: 1, ...DEFAULT_INPUT, netRemuneration: 0 });
    expect(jan.urssafPocket).toBe(104.58);
  });
});

describe("CCA", () => {
  it("tracks the balance without touching the pockets and blocks over-repayment", () => {
    saveSettings({ ccaOpening: 5_000 });
    const plain = upsertEntry({ year: 2026, month: 1, ...DEFAULT_INPUT });
    const e = upsertEntry({ year: 2026, month: 1, ...DEFAULT_INPUT, ccaIn: 1_000, ccaOut: 2_500 });
    expect(e.isCfePocket).toBe(plain.isCfePocket);
    expect(e.spendable).toBe(plain.spendable - 1_500); // net repayment lowers spendable
    expect(() => upsertEntry({ year: 2026, month: 2, ...DEFAULT_INPUT, ccaOut: 3_500.01 })).toThrow(CcaOverdrawnError);
    expect(upsertEntry({ year: 2026, month: 2, ...DEFAULT_INPUT, ccaOut: 3_500 }).ccaOut).toBe(3_500);
    const contrib = upsertEntry({ year: 2026, month: 3, ...DEFAULT_INPUT, ccaIn: 1_000, ccaOut: 400 });
    expect(contrib.tvaPocket).toBe(plain.tvaPocket);
    expect(contrib.spendable).toBe(upsertEntry({ year: 2026, month: 4, ...DEFAULT_INPUT }).spendable + 600); // net contribution counts as cash
    expect(contrib.ccaNet).toBe(600);
  });
});

describe("equipment", () => {
  it("stores assets, depreciates them in later saved months and across years", () => {
    const mar = upsertEntry({
      year: 2026,
      month: 3,
      ...DEFAULT_INPUT,
      expenses: 5_280,
      assets: [{ label: "Laptop", amountHt: 2_400, years: 3 }],
    });
    expect(mar.input.assets).toEqual([{ label: "Laptop", amountHt: 2_400, years: 3 }]);
    expect(mar.depreciation).toBe(66.67);
    const jan = upsertEntry({ year: 2027, month: 1, ...DEFAULT_INPUT });
    expect(jan.depreciation).toBe(66.66);
    // Removing the March asset refreshes the next year's stored columns.
    upsertEntry({ year: 2026, month: 3, ...DEFAULT_INPUT, expenses: 5_280 });
    const row = getDb().prepare("SELECT is_base FROM entries WHERE year = 2027").get() as { is_base: number };
    expect(row.is_base).toBe(listEntries(2027)[0].isBase);
    expect(listEntries(2027)[0].depreciation).toBe(0);
  });

  it("refuses equipment larger than the month's expenses", () => {
    expect(() => upsertEntry({ year: 2026, month: 4, ...DEFAULT_INPUT, assets: [{ label: "", amountHt: 5_000, years: 3 }] })).toThrow(
      AssetsExceedError,
    );
  });
});

describe("expense categories", () => {
  it("round-trips the breakdown without touching the math", () => {
    const plain = upsertEntry({ year: 2026, month: 4, ...DEFAULT_INPUT });
    const e = upsertEntry({ year: 2026, month: 4, ...DEFAULT_INPUT, categories: { software: 1200, travel: 800 } });
    expect(e.input.categories).toEqual({ software: 1200, travel: 800 });
    expect(e.spendable).toBe(plain.spendable);
    expect(upsertEntry({ year: 2026, month: 4, ...DEFAULT_INPUT }).input.categories).toBeUndefined();
  });
});

describe("imported lines", () => {
  it("keeps, replaces and drops the lines saved with a month", async () => {
    const { getLines } = await import("./db");
    const lines = {
      source: "csv" as const,
      importedAt: "2026-12-10T17:00:00Z",
      txs: [
        {
          id: "a",
          date: "2026-11-03",
          side: "debit" as const,
          amount: 120,
          counterparty: "LDLC",
          category: "Matériel",
          method: null,
          vatAmount: 20,
          note: null,
          reference: null,
          account: null,
        },
      ],
      choices: { a: { assignment: "expense" as const, vatRate: 0.2, category: "Matériel" } },
      fill: { expenses: true },
    };
    expect(upsertEntry({ year: 2026, month: 11, ...DEFAULT_INPUT }).lineCount).toBe(0);
    expect(upsertEntry({ year: 2026, month: 11, ...DEFAULT_INPUT }, { lines }).lineCount).toBe(1);
    expect(getLines(2026, 11)).toEqual(lines);
    // Saving without lines keeps them; null drops them.
    expect(upsertEntry({ year: 2026, month: 11, ...DEFAULT_INPUT, netRemuneration: 100 }).lineCount).toBe(1);
    expect(upsertEntry({ year: 2026, month: 11, ...DEFAULT_INPUT }, { lines: null }).lineCount).toBe(0);
    expect(getLines(2026, 11)).toBeNull();
  });
});

describe("invoices", () => {
  it("adds, lists unpaid first, updates and deletes", async () => {
    const { addInvoice, listInvoices, updateInvoice, deleteInvoice } = await import("./invoices");
    const base = { number: null, issuedOn: null, paidOn: null, note: null };
    const a = addInvoice({ ...base, client: "A", amountTtc: 1200, dueOn: "2027-01-31" });
    addInvoice({ ...base, client: "B", amountTtc: 600, dueOn: "2026-12-31" });
    addInvoice({ ...base, client: "C", amountTtc: 300, dueOn: "2026-11-30", paidOn: "2026-12-02" });
    expect(listInvoices().map((i) => i.client)).toEqual(["B", "A", "C"]);
    expect(updateInvoice(a.id, { ...a, paidOn: "2026-12-10" })).toBe(true);
    expect(listInvoices().map((i) => i.client)).toEqual(["B", "A", "C"]);
    expect(listInvoices()[1].paidOn).toBe("2026-12-10");
    expect(deleteInvoice(a.id)).toBe(true);
    expect(listInvoices()).toHaveLength(2);
  });
});

describe("transfers", () => {
  it("ticks, re-ticks with a new amount and unticks a pocket transfer", async () => {
    const { listTransfers, setTransfer } = await import("./db");
    expect(listTransfers(2026, 12)).toEqual([]);
    setTransfer(2026, 12, "tva", { amount: 1600 });
    setTransfer(2026, 12, "urssaf", { amount: 1575 });
    setTransfer(2026, 11, "tva", { amount: 1740 });
    expect(listTransfers(2026, 12).map((t) => [t.pocket, t.amount])).toEqual([
      ["tva", 1600],
      ["urssaf", 1575],
    ]);
    setTransfer(2026, 12, "tva", { amount: 1650 });
    expect(listTransfers(2026, 12).find((t) => t.pocket === "tva")?.amount).toBe(1650);
    setTransfer(2026, 12, "tva", null);
    expect(listTransfers(2026, 12).map((t) => t.pocket)).toEqual(["urssaf"]);
    expect(listTransfers()).toHaveLength(2);
  });
});
