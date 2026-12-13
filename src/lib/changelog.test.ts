import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, deleteEntry, getDb, listChanges, saveSettings, upsertEntry } from "./server/db";
import { diffSnapshots, movedResults, snapshotOf } from "./changelog";
import { DEFAULT_INPUT, DEFAULT_SETTINGS } from "./pockets";

const month = { year: 2026, month: 3, ...DEFAULT_INPUT };

describe("diffSnapshots", () => {
  it("lists only filled-in inputs on create, without settings", () => {
    const changes = diffSnapshots(null, snapshotOf(month, "", DEFAULT_SETTINGS));
    expect(changes.map((c) => c.field)).toEqual(["revenue", "revenueBasis", "expenses", "expensesBasis", "netRemuneration"]);
    expect(changes[0]).toEqual({ field: "revenue", before: null, after: 12_000 });
  });

  it("lists changed inputs and math settings on update", () => {
    const before = snapshotOf(month, null, DEFAULT_SETTINGS);
    const after = snapshotOf({ ...month, netRemuneration: 4_000, assets: [{ label: "Mac", amountHt: 2_000, years: 3 }] }, "  hello ", {
      ...DEFAULT_SETTINGS,
      urssafRate: 0.3,
      tmi: 0.41,
    });
    expect(diffSnapshots(before, after)).toEqual([
      { field: "netRemuneration", before: 3_500, after: 4_000 },
      { field: "assets", before: null, after: [{ label: "Mac", amountHt: 2_000, years: 3 }] },
      { field: "note", before: null, after: "hello" },
      { field: "settings.urssafRate", before: 0.45, after: 0.3 },
    ]);
  });

  it("ignores category order and missing optional amounts", () => {
    const a = snapshotOf({ ...month, urssafDebitPaid: undefined, categories: { software: 10, phone: 5 } }, null, DEFAULT_SETTINGS);
    const b = snapshotOf({ ...month, urssafDebitPaid: 0, categories: { phone: 5, software: 10 } }, null, DEFAULT_SETTINGS);
    expect(diffSnapshots(a, b)).toEqual([]);
  });
});

describe("movedResults", () => {
  it("keeps pockets that moved by a cent or more", () => {
    expect(movedResults({ tva: 1, urssaf: 2, isCfe: 3, spendable: 4 }, { tva: 1.001, urssaf: 2.5, isCfe: 3, spendable: 3 })).toEqual([
      "urssaf",
      "spendable",
    ]);
  });
});

describe("change log in the database", () => {
  beforeEach(() => {
    closeDb();
    getDb(":memory:");
  });
  afterEach(() => closeDb());

  it("records create, update, skips identical saves, and records delete", () => {
    upsertEntry(month);
    upsertEntry(month); // nothing changed
    upsertEntry({ ...month, netRemuneration: 4_000 }, { note: "raise" });
    saveSettings({ cfeExempt: true });
    upsertEntry({ ...month, netRemuneration: 4_000 }, { note: "raise" }); // settings changed
    deleteEntry(2026, 3);
    const log = listChanges();
    expect(log.map((c) => c.action)).toEqual(["delete", "update", "update", "create"]);
    const [del, cfe, raise, create] = log;
    expect(create.before).toBeNull();
    expect(create.after?.tva).toBe(1_600);
    expect(raise.changes.map((c) => c.field)).toEqual(["netRemuneration", "note"]);
    expect(raise.before?.urssaf).toBe(1_575);
    expect(raise.after?.urssaf).toBe(1_800);
    expect(cfe.changes).toEqual([{ field: "settings.cfeExempt", before: false, after: true }]);
    expect(del.after).toBeNull();
    expect(del.changes.find((c) => c.field === "note")).toEqual({ field: "note", before: "raise", after: null });
    expect(create.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it("filters by month", () => {
    upsertEntry(month);
    upsertEntry({ ...month, month: 4 });
    expect(listChanges({ year: 2026, month: 4 }).map((c) => c.month)).toEqual([4]);
  });
});
