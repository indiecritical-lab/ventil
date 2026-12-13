import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCompany, deleteCompany, getCompany, listCompanies, parseCompany, resolveCompany, saveCompany } from "./company";
import { closeDb, getDb, getSettings, listChanges, listEntries, saveSettings, upsertEntry } from "./db";
import { addInvoice, listInvoices } from "./invoices";
import { qontoKeys, qontoKeysStatus, saveQontoKeys } from "../bank/qonto-keys";
import { inCompany } from "./scope";
import { open, seal } from "./secret-box";
import { palette } from "../export/pdf";
import { DEFAULT_INPUT } from "../pockets";

beforeEach(() => {
  closeDb();
  getDb(":memory:");
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
});

describe("companies", () => {
  it("keeps each company's settings, months, change log and invoices apart", () => {
    upsertEntry({ year: 2026, month: 11, ...DEFAULT_INPUT });
    addInvoice({ client: "A", number: null, amountTtc: 100, issuedOn: null, dueOn: "2026-12-01", paidOn: null, note: null });
    const sas = createCompany("Studio SAS", "SAS");
    inCompany(sas, () => {
      expect(listEntries()).toEqual([]);
      expect(listInvoices()).toEqual([]);
      expect(listChanges()).toEqual([]);
      expect(getSettings()).toMatchObject({ legalForm: "SAS", urssafRate: 0.8, urssafMinAnnual: 0, urssafSchedule: "dsn15" });
      // Same month in another company: no UNIQUE clash.
      const e = upsertEntry({ year: 2026, month: 11, ...DEFAULT_INPUT, netRemuneration: 1_000 });
      expect(e.urssafPocket).toBe(800);
      saveSettings({ tmi: 0.11 });
    });
    expect(listEntries()).toHaveLength(1);
    expect(listEntries()[0].urssafPocket).toBe(1_575);
    expect(getSettings().tmi).toBe(0.3);
    expect(listCompanies().map((c) => [c.name, c.legalForm])).toEqual([
      ["", "SARL"],
      ["Studio SAS", "SAS"],
    ]);
  });

  it("applies no minimum contributions to a SAS or an SCI, and keeps it for a SARL", () => {
    const zero = { ...DEFAULT_INPUT, netRemuneration: 0 };
    expect(upsertEntry({ year: 2026, month: 1, ...zero }).urssafFloorTopUp).toBeGreaterThan(0);
    const sas = createCompany("S", "SASU");
    const sci = createCompany("I", "SCI");
    inCompany(sas, () => {
      saveSettings({ urssafMinAnnual: 1_255 }); // ignored for an assimilé salarié
      expect(upsertEntry({ year: 2026, month: 1, ...zero }).urssafPocket).toBe(0);
    });
    inCompany(sci, () => {
      expect(getSettings()).toMatchObject({ tvaRate: 0, cfeMonthly: 0, urssafMinAnnual: 0 });
      expect(upsertEntry({ year: 2026, month: 1, ...zero }).urssafPocket).toBe(0);
    });
  });

  it("falls back to the first company for an unknown cookie and deletes a company with its data", () => {
    const b = createCompany("B", "SAS");
    expect(resolveCompany(String(b))).toBe(b);
    expect(resolveCompany("999")).toBe(1);
    expect(resolveCompany(undefined)).toBe(1);
    inCompany(b, () => upsertEntry({ year: 2026, month: 1, ...DEFAULT_INPUT }));
    deleteCompany(b);
    expect(listCompanies().map((c) => c.id)).toEqual([1]);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM entries WHERE company_id = ?").get(b) as { n: number }).n).toBe(0);
    expect(() => deleteCompany(1)).toThrow(/last company/);
  });

  it("validates PDF brand colours", () => {
    expect(parseCompany({ name: "X", brandColor: "#1A2B3C", brandLight: "#ffffff" })).toMatchObject({
      brandColor: "#1a2b3c",
      brandLight: "#ffffff",
    });
    expect(parseCompany({ name: "X", brandColor: "red" })).toMatch(/brandColor/);
    const sas = createCompany("S", "SAS", { brandColor: "#123456" });
    inCompany(sas, () => {
      saveCompany({ ...getCompany(), brandLight: "#abcdef" });
      expect(getCompany()).toMatchObject({ name: "S", brandColor: "#123456", brandLight: "#abcdef" });
    });
    // The default palette keeps the original hand-picked tints; others are derived from the light colour.
    expect(palette().TINT).toEqual(palette("#017363", "#7fd1c2").TINT);
    expect(palette("#000000", "#ffffff").TINT).toEqual({ type: "RGB", red: 1, green: 1, blue: 1 });
  });
});

describe("Qonto keys", () => {
  it("are stored encrypted, per company, and the secret is never returned", () => {
    const sas = createCompany("S", "SAS");
    expect(saveQontoKeys({ login: "acme-1", secret: "top-secret-value", ibans: "fr76 1234 5678 9012" })).toMatchObject({
      login: "acme-1",
      hasSecret: true,
      ibans: ["FR76123456789012"],
    });
    const raw = (getDb().prepare("SELECT qonto FROM companies WHERE id = 1").get() as { qonto: string }).qonto;
    expect(raw).toMatch(/^v1\./);
    expect(raw).not.toContain("top-secret-value");
    expect(raw).not.toContain("acme-1");
    expect(JSON.stringify(qontoKeysStatus())).not.toContain("top-secret-value");
    expect(qontoKeys()?.secret).toBe("top-secret-value");
    inCompany(sas, () => expect(qontoKeys()).toBeNull());
    // An empty secret keeps the stored one; clear removes them.
    saveQontoKeys({ login: "acme-2", secret: "" });
    expect(qontoKeys()).toMatchObject({ login: "acme-2", secret: "top-secret-value" });
    expect(saveQontoKeys({ ibans: "nope" })).toMatch(/IBAN/);
    saveQontoKeys({ clear: true });
    expect(qontoKeys()).toBeNull();
  });

  it("cannot be read with another encryption key", () => {
    const sealed = seal("hello");
    expect(open(sealed)).toBe("hello");
    const prev = process.env.VENTIL_ENCRYPTION_KEY;
    process.env.VENTIL_ENCRYPTION_KEY = "another-key";
    try {
      expect(() => open(sealed)).toThrow(/not available/);
      saveQontoKeys({ login: "a", secret: "b" });
      process.env.VENTIL_ENCRYPTION_KEY = prev;
      expect(qontoKeysStatus()).toMatchObject({ unreadable: true, hasSecret: false });
    } finally {
      process.env.VENTIL_ENCRYPTION_KEY = prev;
    }
  });
});

describe("IR taxation", () => {
  const month = { year: 2026, month: 3, ...DEFAULT_INPUT }; // 12,000 TTC in, 2,400 TTC out, 3,500 net pay
  it("taxes an EURL's profit at the TMI, with TNS contributions on the profit", async () => {
    const { computeMonth, DEFAULT_SETTINGS } = await import("../pockets");
    const r = computeMonth(month, { ...DEFAULT_SETTINGS, legalForm: "EURL", taxRegime: "IR", tmi: 0.3 });
    // Profit before contributions 8,000; contributions 8,000 × 0.45 / 1.45; pay is a drawing.
    expect(r.urssafPocket).toBe(2_482.76);
    expect(r.isBase).toBe(5_517.24);
    expect(r.isAmount).toBe(1_655.17);
    expect(r.isCfePocket).toBe(1_755.17);
  });

  it("keeps the pay deductible for an SAS at IR and adds 17.2% levies for an SCI", async () => {
    const { computeMonth, DEFAULT_SETTINGS } = await import("../pockets");
    const sas = computeMonth(month, {
      ...DEFAULT_SETTINGS,
      legalForm: "SAS",
      taxRegime: "IR",
      tmi: 0.11,
      urssafRate: 0.8,
      urssafMinAnnual: 0,
    });
    expect(sas.urssafPocket).toBe(2_800);
    expect(sas.isBase).toBe(1_700);
    expect(sas.isAmount).toBe(187);
    const sci = computeMonth(
      { ...month, netRemuneration: 0 },
      { ...DEFAULT_SETTINGS, legalForm: "SCI", taxRegime: "IR", tmi: 0.3, urssafMinAnnual: 0 },
    );
    expect(sci.urssafPocket).toBe(0);
    expect(sci.isAmount).toBe(3_776); // 8,000 × 47.2%
  });

  it("defaults EURL and SCI to IR, the others to IS", () => {
    expect(inCompany(createCompany("E", "EURL"), () => getSettings().taxRegime)).toBe("IR");
    expect(inCompany(createCompany("I", "SCI"), () => getSettings().taxRegime)).toBe("IR");
    expect(inCompany(createCompany("S", "SAS"), () => getSettings().taxRegime)).toBe("IS");
    expect(inCompany(createCompany("S2", "SAS", {}, "IR"), () => getSettings().taxRegime)).toBe("IR");
    expect(getSettings().taxRegime).toBe("IS"); // first company (migrated SARL)
  });
});

describe("settings for sub-accounts and the main account", () => {
  it("validates and stores pocket sharing and the main opening balance", async () => {
    const { parseSettingsPatch } = await import("../validate");
    expect(parseSettingsPatch({ pocketShare: { tva: "tva", urssaf: "urssaf", isCfe: "tva" } })).toEqual({
      pocketShare: { tva: "tva", urssaf: "urssaf", isCfe: "tva" },
    });
    expect(parseSettingsPatch({ pocketShare: { tva: "isCfe", urssaf: "tva", isCfe: "isCfe" } })).toMatch(/own/);
    expect(parseSettingsPatch({ mainOpening: { amount: 1234.567, month: "2026-10" } })).toEqual({
      mainOpening: { amount: 1234.57, month: "2026-10" },
    });
    expect(parseSettingsPatch({ mainOpening: { amount: 1, month: "2026-13" } })).toMatch(/YYYY-MM/);
    expect(parseSettingsPatch({ pocketAccounts: { main: "acc-1" } })).toEqual({ pocketAccounts: { main: "acc-1" } });
    saveSettings({ pocketShare: { tva: "tva", urssaf: "urssaf", isCfe: "tva" }, mainOpening: { amount: 500, month: "2026-11" } });
    expect(getSettings()).toMatchObject({ pocketShare: { isCfe: "tva" }, mainOpening: { amount: 500, month: "2026-11" } });
    expect(getSettings().pocketAccounts).toEqual({ tva: "", urssaf: "", isCfe: "" });
  });
});
