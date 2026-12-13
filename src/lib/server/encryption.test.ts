import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DatabaseKeyError, closeDb, getDb, getEntry, upsertEntry } from "./db";
import { DEFAULT_INPUT } from "../pockets";

let dir: string;
let file: string;
const isPlain = () => fs.readFileSync(file).subarray(0, 15).toString("latin1") === "SQLite format 3";

beforeEach(() => {
  closeDb();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ventil-enc-"));
  file = path.join(dir, "ventil.db");
  process.env.VENTIL_KEY_FILE = path.join(dir, ".ventil-key");
  process.env.VENTIL_ENCRYPTION_KEY = "first-key";
});
afterEach(() => {
  closeDb();
  delete process.env.VENTIL_ENCRYPTION_KEY;
  delete process.env.SESSION_SECRET;
  delete process.env.VENTIL_KEY_FILE;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("database encryption", () => {
  it("creates an encrypted file", () => {
    getDb(file);
    upsertEntry({ year: 2026, month: 2, ...DEFAULT_INPUT }, { note: "Atelier Lumen" });
    closeDb();
    expect(isPlain()).toBe(false);
    expect(fs.readFileSync(file).includes("Atelier Lumen")).toBe(false);
    expect(() => new Database(file).prepare("SELECT 1 FROM sqlite_master").get()).toThrow();
    expect(getDb(file) && getEntry(2026, 2)?.note).toBe("Atelier Lumen");
  });

  it("encrypts a plain database from an earlier version in place", () => {
    const p = new Database(file);
    p.pragma("journal_mode = WAL");
    p.exec("CREATE TABLE marker (x TEXT); INSERT INTO marker VALUES ('Atelier Lumen')");
    p.close();
    expect(isPlain()).toBe(true);
    const d = getDb(file);
    expect(d.prepare("SELECT x FROM marker").get()).toEqual({ x: "Atelier Lumen" });
    closeDb();
    expect(isPlain()).toBe(false);
    expect(fs.readFileSync(file).includes("Atelier Lumen")).toBe(false);
    expect(getDb(file).prepare("SELECT x FROM marker").get()).toEqual({ x: "Atelier Lumen" });
  });

  it("re-keys a file encrypted with an older key", () => {
    delete process.env.VENTIL_ENCRYPTION_KEY;
    process.env.SESSION_SECRET = "older-secret";
    getDb(file);
    upsertEntry({ year: 2026, month: 4, ...DEFAULT_INPUT }, { note: "avant" });
    closeDb();
    process.env.VENTIL_ENCRYPTION_KEY = "new-key";
    getDb(file);
    closeDb();
    delete process.env.SESSION_SECRET;
    getDb(file);
    expect(getEntry(2026, 4)?.note).toBe("avant");
  });

  it("refuses to open with the wrong key", () => {
    getDb(file);
    closeDb();
    process.env.VENTIL_ENCRYPTION_KEY = "wrong";
    expect(() => getDb(file)).toThrow(DatabaseKeyError);
  });
});
