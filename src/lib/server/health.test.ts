import { describe, expect, it } from "vitest";
import { backupCheck, pocketsCheck, qontoCheck, settingsChecks } from "./health";
import { DEFAULT_SETTINGS } from "../pockets";

const file = (date: string) => ({ name: `ventil-${date}.db`, date, bytes: 1, modified: `${date}T03:00:00.000Z` });
const noFailure = { failedAt: null, error: null };

describe("backupCheck", () => {
  it("is ok with today's or yesterday's copy", () => {
    expect(backupCheck(30, [file("2026-12-10")], "2026-12-10", noFailure).status).toBe("ok");
    expect(backupCheck(30, [file("2026-12-09")], "2026-12-11", noFailure).status).toBe("error");
    expect(backupCheck(30, [file("2026-12-09")], "2026-12-10", noFailure).status).toBe("ok");
  });
  it("flags off, missing and failed backups", () => {
    expect(backupCheck(0, [], "2026-12-10", noFailure)).toMatchObject({ state: "off", status: "warn" });
    expect(backupCheck(30, [], "2026-12-10", noFailure)).toMatchObject({ state: "none", status: "error" });
    expect(backupCheck(30, [file("2026-12-10")], "2026-12-10", { failedAt: "x", error: "EACCES" })).toMatchObject({
      state: "failed",
      status: "error",
    });
  });
  it("counts days for a stale backup", () => {
    expect(backupCheck(30, [file("2026-12-01")], "2026-12-10", noFailure).values?.days).toBe(9);
  });
});

describe("qonto and pockets", () => {
  const accounts = [
    { id: "a", name: "Principal", balance: 1 },
    { id: "b", name: "TVA", balance: 1 },
  ];
  it("reports keys", () => {
    expect(qontoCheck(null).status).toBe("info");
    expect(qontoCheck({ error: "auth" })).toMatchObject({ state: "auth", status: "error" });
    expect(qontoCheck({ accounts })).toMatchObject({ status: "ok", values: { accounts: 2 } });
  });
  it("reports unlinked and vanished pockets", () => {
    const s = { ...DEFAULT_SETTINGS, pocketAccounts: { tva: "b", urssaf: "", isCfe: "" } };
    expect(pocketsCheck(s, { accounts })).toMatchObject({ state: "missing", values: { pockets: "URSSAF, IS & CFE" } });
    expect(pocketsCheck({ ...s, pocketAccounts: { tva: "b", urssaf: "zz", isCfe: "a" } }, { accounts })).toMatchObject({
      state: "gone",
      status: "error",
    });
    expect(pocketsCheck({ ...s, pocketAccounts: { tva: "b", urssaf: "a", isCfe: "a" } }, { accounts })).toMatchObject({
      state: "ok",
      values: { tva: "TVA" },
    });
    expect(pocketsCheck(s, null).state).toBe("manual");
  });
});

describe("settingsChecks", () => {
  it("asks to check defaults until confirmed or changed", () => {
    const ids = (s: typeof DEFAULT_SETTINGS) =>
      settingsChecks(s)
        .filter((c) => c.status === "warn")
        .map((c) => c.id);
    expect(ids(DEFAULT_SETTINGS)).toEqual(["tvaDueDay", "capitalSocial", "ccaOpening", "pocketOpening"]);
    expect(ids({ ...DEFAULT_SETTINGS, tvaDueDay: 19, healthConfirmed: ["capitalSocial", "ccaOpening"] })).toEqual(["pocketOpening"]);
  });
});
