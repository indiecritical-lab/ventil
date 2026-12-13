import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backupNow, listBackups, prune } from "./backup";
import { closeDb, getDb, listEntries, openBackup, upsertEntry } from "./db";
import { DEFAULT_INPUT } from "../pockets";

let dir: string;
beforeEach(() => {
  closeDb();
  process.env.VENTIL_ENCRYPTION_KEY = "backup-test-key";
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ventil-backup-"));
  getDb(path.join(dir, "ventil.db"));
});
afterEach(() => {
  closeDb();
  delete process.env.VENTIL_ENCRYPTION_KEY;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("backups", () => {
  it("writes an encrypted copy once a day", async () => {
    upsertEntry({ year: 2026, month: 3, ...DEFAULT_INPUT }, { note: "facture Atelier Lumen" });
    const b = await backupNow({ dir, today: "2026-12-10" });
    expect(b?.name).toBe("ventil-2026-12-10.db");
    expect(await backupNow({ dir, today: "2026-12-10" })).toBeNull();
    const raw = fs.readFileSync(path.join(dir, "ventil-2026-12-10.db"));
    expect(raw.subarray(0, 15).toString("latin1")).not.toBe("SQLite format 3");
    expect(raw.includes("Atelier Lumen")).toBe(false);
    const copy = openBackup(path.join(dir, "ventil-2026-12-10.db"));
    expect(copy.prepare("SELECT COUNT(*) AS n FROM entries").get()).toEqual({ n: 1 });
    copy.close();
    expect(listEntries()).toHaveLength(1);
  });

  it("keeps only the newest files", async () => {
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]) await backupNow({ dir, today: d, keep: 3 });
    expect(listBackups(dir).map((b) => b.date)).toEqual(["2026-12-04", "2026-12-03", "2026-12-02"]);
    fs.writeFileSync(path.join(dir, "notes.txt"), "keep me");
    expect(prune(1, dir)).toEqual(["ventil-2026-12-03.db", "ventil-2026-12-02.db"]);
    expect(fs.existsSync(path.join(dir, "notes.txt"))).toBe(true);
  });
});
