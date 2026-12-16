import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backupNow, listBackups } from "./backup";
import { closeDb, getDb, listEntries, openBackup, upsertEntry } from "./db";
import { qontoKeys, saveQontoKeys } from "../bank/qonto-keys";
import { RestoreError, restoreBackup } from "./restore";
import { DEFAULT_INPUT } from "../pockets";

let dir: string;
let backups: string;
const dbFile = () => path.join(dir, "ventil.db");

function open(key: string) {
  closeDb();
  process.env.VENTIL_ENCRYPTION_KEY = key;
  getDb(dbFile());
}

/** A backup made by an install with `key`, holding one month with `note`, as the bytes a browser sends. */
async function backupFrom(key: string, note: string, withQonto = false): Promise<Uint8Array> {
  const other = fs.mkdtempSync(path.join(os.tmpdir(), "ventil-other-"));
  closeDb();
  process.env.VENTIL_ENCRYPTION_KEY = key;
  getDb(path.join(other, "ventil.db"));
  upsertEntry({ year: 2025, month: 6, ...DEFAULT_INPUT }, { note });
  if (withQonto) saveQontoKeys({ login: "atelier-lumen-1234", secret: "fictional-secret" }, 1);
  const b = await backupNow({ dir: other, today: "2026-12-01" });
  const bytes = new Uint8Array(fs.readFileSync(path.join(other, b!.name)));
  closeDb();
  fs.rmSync(other, { recursive: true, force: true });
  return bytes;
}

const fail = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return err instanceof RestoreError ? err.code : String(err);
  }
  return "no error";
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ventil-restore-"));
  backups = path.join(dir, "backups");
});
afterEach(() => {
  closeDb();
  delete process.env.VENTIL_ENCRYPTION_KEY;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("restore", () => {
  it("replaces the data with a backup of this install and keeps the old data aside", async () => {
    const bytes = await backupFrom("same-key", "facture Atelier Lumen");
    open("same-key");
    upsertEntry({ year: 2026, month: 11, ...DEFAULT_INPUT }, { note: "à remplacer" });
    upsertEntry({ year: 2026, month: 12, ...DEFAULT_INPUT });

    const r = restoreBackup(bytes, { dir, backupDir: backups });
    expect(r).toMatchObject({ companies: 1, months: 1, invoices: 0, qontoToRetype: 0 });
    expect(listEntries().map((e) => [e.year, e.month, e.note])).toEqual([[2025, 6, "facture Atelier Lumen"]]);

    expect(r.snapshot.name).toMatch(/^ventil-\d{4}-\d{2}-\d{2}-avant-restauration-\d{6}\.db$/);
    expect(listBackups(backups).map((b) => b.name)).toEqual([r.snapshot.name]);
    const before = openBackup(path.join(backups, r.snapshot.name));
    expect(before.prepare("SELECT COUNT(*) AS n FROM entries").get()).toEqual({ n: 2 });
    before.close();
    // Nothing left behind in the data folder.
    expect(fs.readdirSync(dir).filter((f) => f.startsWith(".restore-"))).toEqual([]);
  });

  it("reads a backup from another install with that install's key, Qonto keys included", async () => {
    const bytes = await backupFrom("old-server-key", "ancien serveur", true);
    open("new-server-key");
    upsertEntry({ year: 2026, month: 1, ...DEFAULT_INPUT });

    expect(fail(() => restoreBackup(bytes, { dir, backupDir: backups }))).toBe("unreadable");
    expect(fail(() => restoreBackup(bytes, { dir, backupDir: backups, secret: "wrong" }))).toBe("unreadable");
    expect(listEntries()).toHaveLength(1);
    expect(listBackups(backups)).toEqual([]);

    const r = restoreBackup(bytes, { dir, backupDir: backups, secret: " old-server-key\n" });
    expect(r.qontoToRetype).toBe(0);
    expect(listEntries().map((e) => e.note)).toEqual(["ancien serveur"]);
    expect(qontoKeys(1)).toMatchObject({ login: "atelier-lumen-1234", secret: "fictional-secret" });
  });

  it("counts Qonto keys it cannot read back", async () => {
    open("same-key");
    // Sealed by a key this install does not have, and no key given.
    getDb().prepare("UPDATE companies SET qonto = ? WHERE id = 1").run("v1.AAAAAAAA.aXY.dGFn.Y3Q");
    await backupNow({ dir: backups, today: "2026-12-01" });
    const bytes = new Uint8Array(fs.readFileSync(path.join(backups, "ventil-2026-12-01.db")));
    expect(restoreBackup(bytes, { dir, backupDir: backups }).qontoToRetype).toBe(1);
  });

  it("migrates an older backup", async () => {
    open("same-key");
    const old = path.join(dir, "old.db");
    const d = new Database(old);
    d.exec(`
      CREATE TABLE companies (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL DEFAULT '{}', logo BLOB, logo_type TEXT, qonto TEXT);
      CREATE TABLE settings (company_id INTEGER PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE entries (id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL DEFAULT 1, year INTEGER, month INTEGER, settings_json TEXT);
      INSERT INTO companies (id, data) VALUES (3, '{"name":"Atelier Lumen"}');
    `);
    d.close();
    const r = restoreBackup(new Uint8Array(fs.readFileSync(old)), { dir, backupDir: backups });
    expect(r).toMatchObject({ companies: 1, months: 0 });
    const cols = (getDb().prepare("PRAGMA table_info(entries)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain("paid_from_main_json");
    expect(getDb().prepare("SELECT id FROM companies").all()).toEqual([{ id: 3 }]);
  });

  it("refuses files that are not a Ventil database and changes nothing", () => {
    open("same-key");
    upsertEntry({ year: 2026, month: 1, ...DEFAULT_INPUT });
    const other = path.join(dir, "other.db");
    const d = new Database(other);
    d.exec("CREATE TABLE photos (id INTEGER PRIMARY KEY, name TEXT)");
    d.close();
    expect(fail(() => restoreBackup(new Uint8Array(fs.readFileSync(other)), { dir, backupDir: backups }))).toBe("not_ventil");
    expect(fail(() => restoreBackup(new TextEncoder().encode("bonjour, ceci n'est pas une base"), { dir, backupDir: backups }))).toBe(
      "unreadable",
    );
    expect(fail(() => restoreBackup(new Uint8Array(), { dir, backupDir: backups }))).toBe("empty");
    expect(listEntries()).toHaveLength(1);
    expect(listBackups(backups)).toEqual([]);
  });
});
