import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3-multiple-ciphers";
import { snapshotBeforeRestore, type BackupFile } from "./backup";
import { DATABASE_PATH, getDb, migrate, openWith } from "./db";
import { databaseKeyFromSecret, databaseKeys, open, resealFromSecret } from "./secret-box";

/**
 * Restores a backup sent from the browser (a `ventil-….db` file, or any copy of ventil.db).
 *
 * The file is written next to the database, opened with this install's keys (or with the secret of the
 * install that made it), checked, and brought up to the current schema. Only then is the current
 * database copied aside (`ventil-…-avant-restauration-….db`) and its rows replaced, table by table, in
 * one transaction. The database file itself is never swapped: the start-up hook keeps its own
 * connection open, and it sees the new rows like any other write.
 */

/** Largest file accepted: the request body passes the proxy, which keeps at most 10 MB of it. */
export const RESTORE_MAX_BYTES = 10 * 1024 * 1024;

export type RestoreErrorCode = "empty" | "too_large" | "unreadable" | "corrupt" | "not_ventil";

export class RestoreError extends Error {
  constructor(readonly code: RestoreErrorCode) {
    super(code);
  }
}

export interface RestoreResult {
  /** Copy of the database as it was just before. */
  snapshot: BackupFile;
  companies: number;
  months: number;
  invoices: number;
  /** Companies whose Qonto keys could not be decrypted: they have to be typed again. */
  qontoToRetype: number;
}

/** Tables and columns a file must have to be taken for a Ventil database. */
const REQUIRED: Record<string, string[]> = {
  companies: ["id", "data"],
  settings: ["company_id", "data"],
  entries: ["company_id", "year", "month", "settings_json"],
};

const columns = (d: Database.Database, table: string) =>
  (d.prepare(`PRAGMA table_info("${table.replaceAll('"', '""')}")`).all() as { name: string }[]).map((c) => c.name);

const tables = (d: Database.Database) =>
  (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map(
    (r) => r.name,
  );

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Opens and checks the uploaded copy, then migrates it. Throws RestoreError. */
function openUpload(file: string, secret: string | undefined): Database.Database {
  const keys = [...databaseKeys()];
  if (secret?.trim()) keys.push(databaseKeyFromSecret(secret));
  const d = openWith(file, keys);
  if (!d) throw new RestoreError("unreadable");
  try {
    const check = d.pragma("quick_check", { simple: true });
    if (check !== "ok") throw new RestoreError("corrupt");
    const present = new Set(tables(d));
    for (const [table, cols] of Object.entries(REQUIRED)) {
      if (!present.has(table)) throw new RestoreError("not_ventil");
      const have = columns(d, table);
      if (!cols.every((c) => have.includes(c))) throw new RestoreError("not_ventil");
    }
    migrate(d);
    return d;
  } catch (err) {
    d.close();
    if (err instanceof RestoreError) throw err;
    // A file that opens but whose pages do not read (truncated, damaged).
    throw new RestoreError("corrupt");
  }
}

/** Qonto keys sealed by the other install: re-sealed with this install's key when its secret was given. */
function resealQonto(d: Database.Database, secret: string | undefined): number {
  let lost = 0;
  const rows = d.prepare("SELECT id, qonto FROM companies WHERE qonto IS NOT NULL").all() as { id: number; qonto: string }[];
  for (const row of rows) {
    try {
      open(row.qonto);
      continue;
    } catch {
      /* sealed with another key */
    }
    const again = secret?.trim() ? resealFromSecret(row.qonto, secret) : null;
    if (again) d.prepare("UPDATE companies SET qonto = ? WHERE id = ?").run(again, row.id);
    else lost++;
  }
  return lost;
}

/** Replaces every row of the live database with those of `from`, in one transaction. */
function replaceRows(from: Database.Database) {
  const live = getDb();
  const source = new Set(tables(from));
  const hasSequence = !!live.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'").get();
  live.transaction(() => {
    for (const table of tables(live)) {
      live.prepare(`DELETE FROM ${quote(table)}`).run();
      if (hasSequence) live.prepare("DELETE FROM sqlite_sequence WHERE name = ?").run(table);
      if (!source.has(table)) continue;
      const have = new Set(columns(from, table));
      const cols = columns(live, table).filter((c) => have.has(c));
      if (cols.length === 0) continue;
      const list = cols.map(quote).join(", ");
      const insert = live.prepare(`INSERT INTO ${quote(table)} (${list}) VALUES (${cols.map(() => "?").join(", ")})`);
      for (const row of from
        .prepare(`SELECT ${list} FROM ${quote(table)}`)
        .raw()
        .iterate())
        insert.run(...(row as unknown[]));
    }
  })();
}

export function restoreBackup(
  bytes: Uint8Array,
  { secret, dir = path.dirname(DATABASE_PATH), backupDir }: { secret?: string; dir?: string; backupDir?: string } = {},
): RestoreResult {
  if (bytes.length === 0) throw new RestoreError("empty");
  if (bytes.length > RESTORE_MAX_BYTES) throw new RestoreError("too_large");
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  const tmp = path.join(dir, `.restore-${crypto.randomBytes(6).toString("hex")}.db`);
  fs.writeFileSync(/*turbopackIgnore: true*/ tmp, bytes, { mode: 0o600 });
  let d: Database.Database | null = null;
  try {
    d = openUpload(tmp, secret);
    const qontoToRetype = resealQonto(d, secret);
    const snapshot = snapshotBeforeRestore(backupDir ? { dir: backupDir } : {});
    replaceRows(d);
    const count = (sql: string) => (getDb().prepare(sql).get() as { n: number }).n;
    return {
      snapshot,
      companies: count("SELECT COUNT(*) AS n FROM companies"),
      months: count("SELECT COUNT(*) AS n FROM entries"),
      invoices: count("SELECT COUNT(*) AS n FROM invoices"),
      qontoToRetype,
    };
  } finally {
    d?.close();
    for (const f of [tmp, `${tmp}-wal`, `${tmp}-shm`, `${tmp}-journal`]) fs.rmSync(/*turbopackIgnore: true*/ f, { force: true });
  }
}
