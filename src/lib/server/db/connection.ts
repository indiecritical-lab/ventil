import Database from "better-sqlite3-multiple-ciphers";
import fs from "node:fs";
import path from "node:path";
import { databaseKeys } from "../secret-box";

export const DATABASE_PATH = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "ventil.db");

/**
 * Every company's rows carry `company_id`; the companies row holds the PDF header, logo and encrypted
 * Qonto keys. There are no foreign keys: `deleteCompanyData` removes a company's rows explicitly.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS companies (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  data        TEXT NOT NULL DEFAULT '{}',
  logo        BLOB,
  logo_type   TEXT,
  qonto       TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  company_id  INTEGER PRIMARY KEY,
  data        TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS entries (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id         INTEGER NOT NULL DEFAULT 1,
  year               INTEGER NOT NULL,
  month              INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  revenue            REAL NOT NULL,
  revenue_basis      TEXT NOT NULL CHECK (revenue_basis IN ('TTC','HT')),
  expenses           REAL NOT NULL,
  expenses_basis     TEXT NOT NULL CHECK (expenses_basis IN ('TTC','HT')),
  expenses_tva_rate  REAL,
  net_remuneration   REAL NOT NULL,
  urssaf_debit_paid  REAL NOT NULL DEFAULT 0,
  tva_paid           REAL NOT NULL DEFAULT 0,
  is_cfe_paid        REAL NOT NULL DEFAULT 0,
  cca_in             REAL NOT NULL DEFAULT 0,
  cca_out            REAL NOT NULL DEFAULT 0,
  other_in           REAL NOT NULL DEFAULT 0,
  other_out          REAL NOT NULL DEFAULT 0,
  loan_in            REAL NOT NULL DEFAULT 0,
  capital_in         REAL NOT NULL DEFAULT 0,
  dividends_in       REAL NOT NULL DEFAULT 0,
  skip_urssaf        INTEGER NOT NULL DEFAULT 0,
  skip_is            INTEGER NOT NULL DEFAULT 0,
  main_to_pockets    REAL,
  paid_from_main_json TEXT,
  assets_json        TEXT,
  categories_json    TEXT,
  lines_json         TEXT,
  note               TEXT,
  settings_json      TEXT NOT NULL,
  revenue_ht         REAL NOT NULL,
  revenue_ttc        REAL NOT NULL,
  expenses_ht        REAL NOT NULL,
  expenses_ttc       REAL NOT NULL,
  tva_pocket         REAL NOT NULL,
  urssaf_pocket      REAL NOT NULL,
  is_base            REAL NOT NULL,
  is_amount          REAL NOT NULL,
  cfe_provision      REAL NOT NULL,
  is_cfe_pocket      REAL NOT NULL,
  spendable          REAL NOT NULL,
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (company_id, year, month)
);

CREATE TABLE IF NOT EXISTS entry_changes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id    INTEGER NOT NULL DEFAULT 1,
  year          INTEGER NOT NULL,
  month         INTEGER NOT NULL,
  action        TEXT NOT NULL CHECK (action IN ('create','update','delete')),
  changes_json  TEXT NOT NULL,
  before_json   TEXT,
  after_json    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS entry_changes_company_month ON entry_changes (company_id, year, month);

CREATE TABLE IF NOT EXISTS invoices (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id  INTEGER NOT NULL DEFAULT 1,
  client      TEXT NOT NULL,
  number      TEXT,
  amount_ttc  REAL NOT NULL,
  issued_on   TEXT,
  due_on      TEXT NOT NULL,
  paid_on     TEXT,
  note        TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS invoices_company ON invoices (company_id);

-- Transfers to the pocket sub-accounts that were ticked as done on the month page. Only a record of
-- what you did at the bank: no math reads it. amount = the transfer when it was ticked.
CREATE TABLE IF NOT EXISTS transfers (
  company_id  INTEGER NOT NULL DEFAULT 1,
  year        INTEGER NOT NULL,
  month       INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  pocket      TEXT NOT NULL CHECK (pocket IN ('tva','urssaf','isCfe')),
  amount      REAL NOT NULL,
  done_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (company_id, year, month, pocket)
);
`;

let db: Database.Database | null = null;

/** Columns added after the tables were first created, for databases made by an earlier version. */
const ADDED_COLUMNS: [table: string, column: string, type: string][] = [
  ["entries", "other_in", "REAL NOT NULL DEFAULT 0"],
  ["entries", "other_out", "REAL NOT NULL DEFAULT 0"],
  ["entries", "skip_urssaf", "INTEGER NOT NULL DEFAULT 0"],
  ["entries", "skip_is", "INTEGER NOT NULL DEFAULT 0"],
  ["entries", "main_to_pockets", "REAL"],
  ["entries", "loan_in", "REAL NOT NULL DEFAULT 0"],
  ["entries", "capital_in", "REAL NOT NULL DEFAULT 0"],
  ["entries", "dividends_in", "REAL NOT NULL DEFAULT 0"],
  ["entries", "paid_from_main_json", "TEXT"],
];

const PLAIN_HEADER = "SQLite format 3\0";

export class DatabaseKeyError extends Error {
  constructor(file: string) {
    super(
      `Cannot open ${file}: none of the available keys decrypts it. Restore the VENTIL_ENCRYPTION_KEY ` +
        `(or SESSION_SECRET / .ventil-key) that was set when it was last used.`,
    );
  }
}

function applyKey(d: Database.Database, passphrase: string) {
  d.pragma("cipher = 'sqlcipher'");
  d.pragma("legacy = 4");
  d.pragma(`key = '${passphrase}'`);
}

/** Re-encrypts an open database with `passphrase` (a plain one is encrypted). Needs rollback journal mode. */
function rekey(d: Database.Database, passphrase: string) {
  d.pragma("wal_checkpoint(TRUNCATE)");
  d.pragma("journal_mode = DELETE");
  d.pragma("cipher = 'sqlcipher'");
  d.pragma("legacy = 4");
  d.pragma(`rekey = '${passphrase}'`);
}

function isPlain(file: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(/*turbopackIgnore: true*/ file, "r");
    const head = Buffer.alloc(16);
    const n = fs.readSync(fd, head, 0, 16, 0);
    return n === 16 && head.toString("latin1") === PLAIN_HEADER;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * Opens the file encrypted with SQLCipher. A plain file (from an earlier version) is encrypted in
 * place; a file encrypted with an older key is re-keyed with the current one.
 */
function openEncrypted(file: string): Database.Database {
  const [current, ...older] = databaseKeys();
  const exists = fs.existsSync(/*turbopackIgnore: true*/ file) && fs.statSync(/*turbopackIgnore: true*/ file).size > 0;
  if (exists && isPlain(file)) {
    const d = new Database(file);
    rekey(d, current);
    console.log(`[ventil] ${file} is now encrypted`);
    return d;
  }
  for (const key of [current, ...older]) {
    const d = new Database(file);
    applyKey(d, key);
    try {
      d.prepare("SELECT COUNT(*) FROM sqlite_master").get();
    } catch {
      d.close();
      continue;
    }
    if (key !== current) {
      rekey(d, current);
      console.log(`[ventil] ${file} re-encrypted with the current key`);
    }
    return d;
  }
  throw new DatabaseKeyError(file);
}

/** Opens the database once and brings its schema up to date. Pass ':memory:' in tests. */
export function getDb(file: string = DATABASE_PATH): Database.Database {
  if (db) return db;
  let d: Database.Database;
  if (file === ":memory:") d = new Database(file);
  else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    d = openEncrypted(file);
  }
  d.pragma("journal_mode = WAL");
  migrate(d);
  db = d;
  return d;
}

/** Brings a database's schema up to date: missing tables and columns, and at least one company. */
export function migrate(d: Database.Database) {
  d.exec(SCHEMA);
  for (const [table, column, type] of ADDED_COLUMNS) {
    const existing = (d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    if (!existing.includes(column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  // There is always at least one company.
  if (!d.prepare("SELECT 1 FROM companies LIMIT 1").get()) d.prepare("INSERT INTO companies (id, data) VALUES (1, '{}')").run();
}

/**
 * Opens a database file that may come from another install: plain SQLite, or encrypted with one of
 * `passphrases` (SQLCipher, as `openEncrypted` writes it). Null when none of them reads it.
 */
export function openWith(file: string, passphrases: string[]): Database.Database | null {
  if (isPlain(file)) {
    const d = new Database(file);
    try {
      d.prepare("SELECT COUNT(*) FROM sqlite_master").get();
      return d;
    } catch {
      d.close();
      return null;
    }
  }
  for (const key of passphrases) {
    const d = new Database(file);
    applyKey(d, key);
    try {
      d.prepare("SELECT COUNT(*) FROM sqlite_master").get();
      return d;
    } catch {
      d.close();
    }
  }
  return null;
}

/** Opens a backup copy (same keys as the database), read-only. */
export function openBackup(file: string): Database.Database {
  for (const key of databaseKeys()) {
    const d = new Database(file, { readonly: true });
    applyKey(d, key);
    try {
      d.prepare("SELECT COUNT(*) FROM sqlite_master").get();
      return d;
    } catch {
      d.close();
    }
  }
  return new Database(file, { readonly: true });
}

/** Closes the connection (tests). */
export function closeDb() {
  db?.close();
  db = null;
}

/** Deletes every row of one company (its settings, months, change log, invoices and the company itself). */
export function deleteCompanyData(id: number) {
  const d = getDb();
  d.transaction(() => {
    for (const t of ["entries", "entry_changes", "invoices", "settings", "transfers"])
      d.prepare(`DELETE FROM ${t} WHERE company_id = ?`).run(id);
    d.prepare("DELETE FROM companies WHERE id = ?").run(id);
  })();
}
