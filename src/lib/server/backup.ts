import fs from "node:fs";
import path from "node:path";
import { DATABASE_PATH, getDb } from "./db";

/**
 * Daily copies of the database, `ventil-YYYY-MM-DD.db` in BACKUP_DIR, made with `VACUUM INTO` so they
 * are consistent while the app writes and encrypted with the same key as the database (SQLite's backup
 * API cannot copy an encrypted file). Only the newest BACKUP_KEEP files are kept; 0 turns
 * the automatic copy off.
 */

export const BACKUP_DIR = process.env.BACKUP_DIR || path.join(path.dirname(DATABASE_PATH), "backups");
const NAME_RX = /^ventil-(\d{4}-\d{2}-\d{2})(?:-[a-z0-9-]+)?\.db$/;

/**
 * A backup file name as `backupNow` writes it (`ventil-YYYY-MM-DD.db`), or with a suffix, as the copy
 * made before a restore (`ventil-YYYY-MM-DD-avant-restauration-HHMMSS.db`).
 */
export const isBackupName = (name: string) => NAME_RX.test(name);

export function backupKeep(): number {
  const raw = process.env.BACKUP_KEEP;
  if (raw === undefined || raw.trim() === "") return 30;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : 30;
}

export interface BackupFile {
  name: string;
  /** Day of the backup, YYYY-MM-DD (Paris time). */
  date: string;
  bytes: number;
  /** ISO time the file was written. */
  modified: string;
}

/** Today in Europe/Paris, YYYY-MM-DD. */
export function parisToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Backups on disk, newest first. */
export function listBackups(dir = BACKUP_DIR): BackupFile[] {
  let names: string[];
  try {
    names = fs.readdirSync(/*turbopackIgnore: true*/ dir);
  } catch {
    return [];
  }
  return names
    .map((name) => {
      const m = NAME_RX.exec(name);
      if (!m) return null;
      const st = fs.statSync(/*turbopackIgnore: true*/ path.join(dir, name));
      return { name, date: m[1], bytes: st.size, modified: st.mtime.toISOString() };
    })
    .filter((b): b is BackupFile => b !== null)
    .sort((a, b) => b.date.localeCompare(a.date) || b.modified.localeCompare(a.modified));
}

/** Removes the oldest backups so that at most `keep` remain. Returns the removed names. */
export function prune(keep: number, dir = BACKUP_DIR): string[] {
  if (keep <= 0) return [];
  const old = listBackups(dir).slice(keep);
  for (const b of old) fs.rmSync(/*turbopackIgnore: true*/ path.join(dir, b.name), { force: true });
  return old.map((b) => b.name);
}

/**
 * Writes today's backup (replacing today's file when `force`), then prunes. Returns the file, or
 * null when today's backup already exists and `force` is false.
 */
export async function backupNow({
  force = false,
  dir = BACKUP_DIR,
  keep = backupKeep(),
  today = parisToday(),
} = {}): Promise<BackupFile | null> {
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  const name = `ventil-${today}.db`;
  const dest = path.join(dir, name);
  if (!force && fs.existsSync(/*turbopackIgnore: true*/ dest)) return null;
  copyTo(dest);
  prune(Math.max(keep, 1), dir);
  const st = fs.statSync(/*turbopackIgnore: true*/ dest);
  return { name, date: today, bytes: st.size, modified: st.mtime.toISOString() };
}

/** Writes `dest` from the open database, through a temporary name so a crash never leaves half a file. */
function copyTo(dest: string) {
  const tmp = `${dest}.tmp`;
  fs.rmSync(/*turbopackIgnore: true*/ tmp, { force: true });
  getDb().prepare("VACUUM INTO ?").run(tmp);
  fs.renameSync(/*turbopackIgnore: true*/ tmp, dest);
}

/**
 * Copy of the database as it is now, taken before a restore replaces it:
 * `ventil-YYYY-MM-DD-avant-restauration-HHMMSS.db`, listed and downloadable with the daily ones.
 */
export function snapshotBeforeRestore({ dir = BACKUP_DIR, now = new Date() } = {}): BackupFile {
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  const today = parisToday(now);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
    .format(now)
    .replaceAll(":", "");
  const name = `ventil-${today}-avant-restauration-${time}.db`;
  const dest = path.join(dir, name);
  copyTo(dest);
  const st = fs.statSync(/*turbopackIgnore: true*/ dest);
  return { name, date: today, bytes: st.size, modified: st.mtime.toISOString() };
}

let timer: ReturnType<typeof setInterval> | null = null;

/**
 * Last automatic backup failure, for the health check. Kept on globalThis because the start-up hook
 * and the API routes are bundled separately and do not share module state.
 */
const STATE_KEY = Symbol.for("ventil.backupState");
type BackupState = { failedAt: string | null; error: string | null };
export function backupState(): BackupState {
  const g = globalThis as unknown as Record<symbol, BackupState>;
  return (g[STATE_KEY] ??= { failedAt: null, error: null });
}

/** Starts the daily backup: once at start-up if today's file is missing, then checked every hour. */
export function startBackups() {
  if (timer || backupKeep() === 0) return;
  const run = () =>
    backupNow().then(
      (b) => {
        Object.assign(backupState(), { failedAt: null, error: null });
        if (b) console.log(`[ventil] backup written: ${path.join(BACKUP_DIR, b.name)}`);
      },
      (err) => {
        Object.assign(backupState(), { failedAt: new Date().toISOString(), error: err instanceof Error ? err.message : String(err) });
        console.error("[ventil] backup failed:", err);
      },
    );
  run();
  timer = setInterval(run, 60 * 60 * 1000);
  timer.unref?.();
}
