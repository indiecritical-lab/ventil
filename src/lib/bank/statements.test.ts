import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { monthStatements } from "./receipts";
import { QontoError, type QontoStatement } from "./qonto";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ventil-statements-"));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => new Response(new TextEncoder().encode(`%PDF-1.7 ${url}`))),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(dir, { recursive: true });
});

const now = new Date("2026-12-12T10:00:00Z");
const list: QontoStatement[] = [
  { id: "st-main", account: "Compte principal", main: true, fileName: "releve.pdf", url: "https://files.qonto.test/a" },
  { id: "st-tva", account: "TVA", main: false, fileName: "releve-tva.pdf", url: "https://files.qonto.test/b" },
];

describe("Qonto statements for the month ZIP", () => {
  it("downloads once, then reads them from disk", async () => {
    const load = vi.fn(async () => list);
    const a = await monthStatements(2026, 11, { dir, now, load, enabled: true });
    expect(a.problem).toBeNull();
    expect(a.files.map((f) => [f.account, f.main])).toEqual([
      ["Compte principal", true],
      ["TVA", false],
    ]);
    const b = await monthStatements(2026, 11, { dir, now, load, enabled: true });
    expect(b.files).toHaveLength(2);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("says why there is none", async () => {
    expect((await monthStatements(2026, 12, { dir, now, enabled: true, load: async () => list })).problem).toBe("notOver");
    expect((await monthStatements(2026, 11, { dir, now, enabled: false })).problem).toBe("disabled");
    expect((await monthStatements(2026, 10, { dir, now, enabled: true, load: async () => [] })).problem).toBe("none");
    const denied = async (): Promise<QontoStatement[]> => {
      throw new QontoError("auth", 403);
    };
    expect((await monthStatements(2026, 9, { dir, now, enabled: true, load: denied })).problem).toBe("denied");
  });
});
