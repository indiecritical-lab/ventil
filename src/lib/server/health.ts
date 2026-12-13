import fs from "node:fs";
import path from "node:path";
import { authEnabled } from "./auth";
import { BACKUP_DIR, backupKeep, backupState, listBackups, parisToday, type BackupFile } from "./backup";
import { DATABASE_PATH, getSettings, listEntries, type Entry } from "./db";
import { keySource } from "./secret-box";
import { POCKETS, type Pocket } from "../planning/balances";
import { projectYear } from "../planning/projection";
import { unsavedMonths } from "../planning/deadlines";
import { exampleSecretsInUse } from "./example-env";
import { QontoError, fetchBalances, qontoEnabled, type QontoAccountBalance } from "../bank/qonto";
import { DEFAULT_SETTINGS, mathSettings, type Settings } from "../pockets";

/**
 * Setup health check. Each item has an id the UI turns into a sentence, a status (ok, warn, error or
 * info) and the values the sentence needs.
 */

export type HealthStatus = "ok" | "warn" | "error" | "info";

export interface HealthCheck {
  id: string;
  /** Which variant of the sentence applies (e.g. "off", "stale"). */
  state: string;
  status: HealthStatus;
  values?: Record<string, string | number | null>;
  /** A default value that may well be right: the user can confirm it to silence the warning. */
  confirmable?: boolean;
}

export interface HealthReport {
  at: string;
  checks: HealthCheck[];
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Daily backups: on, recent, no failure since the last success. */
export function backupCheck(
  keep: number,
  files: BackupFile[],
  today: string,
  failure: { failedAt: string | null; error: string | null },
): HealthCheck {
  const base = { id: "backups" };
  const last = files[0];
  const values = { count: files.length, keep, last: last?.modified ?? null, dir: BACKUP_DIR };
  if (keep === 0) return { ...base, state: "off", status: "warn", values };
  if (failure.failedAt)
    return { ...base, state: "failed", status: "error", values: { ...values, error: failure.error, failedAt: failure.failedAt } };
  if (!last) return { ...base, state: "none", status: "error", values };
  // The copy runs at start-up then hourly: yesterday's file is fine during the first hour of the day.
  const age = daysBetween(last.date, today);
  if (age > 1) return { ...base, state: "stale", status: "error", values: { ...values, days: age } };
  return { ...base, state: "ok", status: "ok", values };
}

/** Database file present, its folder writable, and its encryption key kept outside the data folder. */
function databaseCheck(file = DATABASE_PATH): HealthCheck {
  try {
    fs.accessSync(path.dirname(file), fs.constants.W_OK);
    const size = [file, `${file}-wal`].reduce((sum, f) => sum + (fs.existsSync(f) ? fs.statSync(f).size : 0), 0);
    // Encrypted either way, but with the key file in the same folder a copy of that folder opens it.
    if (keySource() === "file") return { id: "database", state: "keyBeside", status: "warn", values: { path: file, bytes: size } };
    return { id: "database", state: "ok", status: "ok", values: { path: file, bytes: size } };
  } catch {
    return { id: "database", state: "readonly", status: "error", values: { path: file } };
  }
}

function passwordCheck(): HealthCheck {
  if (!authEnabled()) return { id: "password", state: "off", status: process.env.NODE_ENV === "production" ? "error" : "warn" };
  const examples = exampleSecretsInUse();
  if (examples.length) return { id: "password", state: "example", status: "error", values: { names: examples.join(", ") } };
  if ((process.env.APP_PASSWORD ?? "").length < 12) return { id: "password", state: "short", status: "warn" };
  return { id: "password", state: process.env.SESSION_SECRET ? "ok" : "noSecret", status: "ok" };
}

type QontoResult = { accounts: QontoAccountBalance[] } | { error: QontoError["code"] | "unknown" } | null;

export function qontoCheck(r: QontoResult): HealthCheck {
  if (r === null) return { id: "qonto", state: "off", status: "info" };
  if ("error" in r)
    return {
      id: "qonto",
      state: r.error === "auth" ? "auth" : r.error === "rate" ? "rate" : "unavailable",
      status: r.error === "rate" ? "warn" : "error",
    };
  return { id: "qonto", state: "ok", status: "ok", values: { accounts: r.accounts.length } };
}

/** Each pocket linked to an existing Qonto account (needed for the automatic pocket check). */
export function pocketsCheck(s: Settings, r: QontoResult): HealthCheck {
  const linked = POCKETS.filter((p) => s.pocketAccounts[p]);
  if (r === null) return { id: "pockets", state: "manual", status: "info" };
  if ("error" in r) return { id: "pockets", state: "unknown", status: "info", values: { linked: linked.length } };
  const ids = new Set(r.accounts.map((a) => a.id));
  const name = (p: Pocket) => (p === "isCfe" ? "IS & CFE" : p.toUpperCase());
  const missing = POCKETS.filter((p) => !s.pocketAccounts[p]);
  const gone = POCKETS.filter((p) => s.pocketAccounts[p] && !ids.has(s.pocketAccounts[p]));
  if (gone.length) return { id: "pockets", state: "gone", status: "error", values: { pockets: gone.map(name).join(", ") } };
  if (missing.length) return { id: "pockets", state: "missing", status: "warn", values: { pockets: missing.map(name).join(", ") } };
  const label = (p: Pocket) => r.accounts.find((a) => a.id === s.pocketAccounts[p])?.name ?? "";
  return { id: "pockets", state: "ok", status: "ok", values: { tva: label("tva"), urssaf: label("urssaf"), isCfe: label("isCfe") } };
}

/**
 * Settings that only the user knows. A value still equal to the default may be right: it shows as
 * "to check" until confirmed.
 */
export function settingsChecks(s: Settings): HealthCheck[] {
  const confirmed = new Set(s.healthConfirmed);
  const item = (id: string, isDefault: boolean, values: Record<string, string | number | null>): HealthCheck =>
    isDefault && !confirmed.has(id)
      ? { id, state: "default", status: "warn", values, confirmable: true }
      : { id, state: "ok", status: "ok", values };
  const opening = s.pocketOpening;
  return [
    item("tvaDueDay", s.tvaDueDay === DEFAULT_SETTINGS.tvaDueDay, { day: s.tvaDueDay, filing: s.tvaFiling }),
    item("capitalSocial", s.capitalSocial === DEFAULT_SETTINGS.capitalSocial, { amount: s.capitalSocial }),
    item("ccaOpening", s.ccaOpening === DEFAULT_SETTINGS.ccaOpening, { amount: s.ccaOpening }),
    item("pocketOpening", !opening.tva && !opening.urssaf && !opening.isCfe, {
      tva: opening.tva,
      urssaf: opening.urssaf,
      isCfe: opening.isCfe,
    }),
  ];
}

/** Saved months: the year's projected profit, finished months not saved, months saved with older settings. */
function monthsChecks(entries: Entry[], s: Settings, today: string): HealthCheck[] {
  const year = Number(today.slice(0, 4));
  const out: HealthCheck[] = [];
  const proj = projectYear(entries, s, year);
  out.push(
    proj
      ? { id: "profit", state: "ok", status: "ok", values: { year, profit: proj.projected.profit, months: proj.savedMonths } }
      : { id: "profit", state: "none", status: "warn", values: { year } },
  );
  const missing = unsavedMonths(entries, today, s.businessStart);
  out.push(
    missing.length
      ? {
          id: "unsaved",
          state: "missing",
          status: "warn",
          values: { count: missing.length, first: `${missing[0].year}-${String(missing[0].month).padStart(2, "0")}` },
        }
      : { id: "unsaved", state: entries.length ? "ok" : "empty", status: entries.length ? "ok" : "info" },
  );
  const current = JSON.stringify(mathSettings(s));
  const stale = entries.filter((e) => JSON.stringify(mathSettings(e.settings)) !== current).length;
  out.push(
    stale ? { id: "snapshots", state: "stale", status: "info", values: { count: stale } } : { id: "snapshots", state: "ok", status: "ok" },
  );
  return out;
}

async function qontoProbe(): Promise<QontoResult> {
  if (!qontoEnabled()) return null;
  try {
    return { accounts: await fetchBalances() };
  } catch (err) {
    return { error: err instanceof QontoError ? err.code : "unknown" };
  }
}

export async function runHealthChecks(): Promise<HealthReport> {
  const settings = getSettings();
  const today = parisToday();
  const qonto = await qontoProbe();
  const checks: HealthCheck[] = [
    backupCheck(backupKeep(), listBackups(), today, backupState()),
    databaseCheck(),
    passwordCheck(),
    qontoCheck(qonto),
    pocketsCheck(settings, qonto),
    ...settingsChecks(settings),
    ...monthsChecks(listEntries(), settings, today),
  ];
  return { at: new Date().toISOString(), checks };
}
