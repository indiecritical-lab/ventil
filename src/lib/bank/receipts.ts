import fs from "node:fs";
import path from "node:path";
import type { BankTx, MonthLines } from "./transactions";
import { DATABASE_PATH } from "../server/db";
import { FIRST_COMPANY, cid } from "../server/scope";
import { QontoError, fetchMonth, fetchStatements, qontoEnabled, type QontoMonth, type QontoStatement } from "./qonto";
import { toCents } from "../money";
import { listManual, readManual } from "./manual-receipts";

/**
 * Receipts (justificatifs) attached in Qonto to the month's transactions, for the monthly PDF. Each
 * file is downloaded once into RECEIPTS_DIR, named by attachment id, so a later PDF of the same
 * month needs no Qonto call when every receipt is already on disk.
 */

const RECEIPTS_DIR = process.env.RECEIPTS_DIR || path.join(path.dirname(DATABASE_PATH), "receipts");
export const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** The current company's receipts folder: the first company uses RECEIPTS_DIR itself, the others a sub-folder each. */
export const companyReceiptsDir = () => (cid() === FIRST_COMPANY ? RECEIPTS_DIR : path.join(RECEIPTS_DIR, `company-${cid()}`));
const MAX_BYTES = 25 * 1024 * 1024;
/** How long a month's "which receipts exist" answer is trusted before asking Qonto again. */
const INDEX_TTL = 10 * 60_000;

export interface ReceiptFile {
  id: string;
  name: string;
  type: string;
  bytes: Uint8Array;
}

export type ReceiptStatus = "attached" | "missing" | "lost" | "unknown";

export interface LineReceipts {
  status: ReceiptStatus;
  files: ReceiptFile[];
  /** Attachments that could not be downloaded. */
  failed: number;
}

export interface MonthReceipts {
  byLine: Record<string, LineReceipts>;
  /** Why receipts could not be read at all (Qonto not configured, rate limit, ...), else null. */
  problem: "disabled" | "error" | null;
}

interface Meta {
  name: string;
  type: string;
}

interface MonthIndex {
  fetchedAt: number;
  /** Line id -> attachment ids (empty: no receipt). */
  lines: Record<string, string[]>;
  lost: string[];
  meta: Record<string, Meta>;
}

const fileOf = (dir: string, id: string) => path.join(/*turbopackIgnore: true*/ dir, id);
const indexPath = (dir: string, year: number, month: number) =>
  path.join(/*turbopackIgnore: true*/ dir, `index-${year}-${String(month).padStart(2, "0")}.json`);

/** A kept file's bytes, or null when it is not there. */
function readBytes(file: string): Uint8Array | null {
  try {
    return new Uint8Array(fs.readFileSync(/*turbopackIgnore: true*/ file));
  } catch {
    return null;
  }
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Qonto transaction matching a saved line: same id, CSV "ID de la transaction", else same day, side and amount. */
function match(tx: BankTx, month: QontoMonth, used: Set<string>): BankTx | undefined {
  const byId = month.transactions.find((t) => t.id === tx.id) ?? month.transactions.find((t) => t.id === month.refs[tx.id]);
  if (byId) return byId;
  const same = month.transactions.find(
    (t) => !used.has(t.id) && t.date === tx.date && t.side === tx.side && toCents(t.amount) === toCents(tx.amount),
  );
  if (same) used.add(same.id);
  return same;
}

async function download(url: string): Promise<Uint8Array | null> {
  // Qonto's links point at its file storage over HTTPS; nothing else is fetched.
  if (!/^https:\/\//.test(url)) return null;
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return null;
    // Refuse an oversized file before reading it into memory.
    if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) {
      await res.body?.cancel();
      return null;
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.length && buf.length <= MAX_BYTES ? buf : null;
  } catch {
    return null;
  }
}

/** The receipts of each saved line of the month. Never throws: problems end up in `problem` / `failed`. */
export async function monthReceipts(
  year: number,
  month: number,
  lines: MonthLines,
  opts: { dir?: string; now?: number; load?: (y: number, m: number) => Promise<QontoMonth>; enabled?: boolean } = {},
): Promise<MonthReceipts> {
  const dir = opts.dir ?? companyReceiptsDir();
  const now = opts.now ?? Date.now();
  const enabled = opts.enabled ?? qontoEnabled();
  const load = opts.load ?? fetchMonth;
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });

  // What we know without asking Qonto: ids saved with API-imported lines, and the last listing.
  let index = readJson<MonthIndex>(indexPath(dir, year, month));
  const known = (tx: BankTx): string[] | undefined => index?.lines[tx.id] ?? tx.receipts?.map((r) => r.id);
  const onDisk = (id: string) => SAFE_ID.test(id) && fs.existsSync(fileOf(dir, id));
  const complete = lines.txs.every((tx) => {
    const ids = known(tx);
    return ids !== undefined && ids.length > 0 && ids.every(onDisk);
  });
  const fresh = index && now - index.fetchedAt < INDEX_TTL;

  const notDownloaded = lines.txs.some((tx) => (known(tx) ?? []).some((id) => SAFE_ID.test(id) && !onDisk(id)));

  // Receipts attached by hand (CSV imports, or a receipt Qonto doesn't have).
  const manual = listManual(dir, year, month);
  const hasManual = lines.txs.some((tx) => manual[tx.id]?.length);

  let problem: MonthReceipts["problem"] = null;
  let links: QontoMonth["files"] = {};
  if (!complete && (!fresh || notDownloaded)) {
    // Without Qonto, hand-attached receipts still count: lines without one are just missing.
    if (!enabled) problem = hasManual ? null : "disabled";
    else {
      try {
        const q = await load(year, month);
        const used = new Set<string>();
        index = { fetchedAt: now, lines: {}, lost: [], meta: {} };
        for (const tx of lines.txs) {
          const t = match(tx, q, used);
          if (!t) continue;
          index.lines[tx.id] = (t.receipts ?? []).map((r) => r.id).filter((id) => SAFE_ID.test(id));
          for (const r of t.receipts ?? []) index.meta[r.id] = { name: r.name, type: r.type };
          if (t.receiptLost) index.lost.push(tx.id);
        }
        links = q.files;
        fs.writeFileSync(/*turbopackIgnore: true*/ indexPath(dir, year, month), JSON.stringify(index));
      } catch (err) {
        console.error(`[receipts] ${year}-${month}: ${err instanceof Error ? err.message : "error"}`);
        problem = "error";
      }
    }
  }

  const byLine: Record<string, LineReceipts> = {};
  for (const tx of lines.txs) {
    const ids = (known(tx) ?? []).filter((id) => SAFE_ID.test(id));
    const lost = !!index?.lost.includes(tx.id) || !!tx.receiptLost;
    const files: ReceiptFile[] = [];
    let failed = 0;
    for (const id of ids) {
      const file = fileOf(dir, id);
      const metaFile = `${file}.json`;
      // Read what is kept; download only what is missing (no exists-then-read check).
      let bytes = readBytes(file);
      if (!bytes && links[id]) {
        const fetched = await download(links[id].url);
        if (fetched) {
          fs.writeFileSync(/*turbopackIgnore: true*/ file, fetched);
          fs.writeFileSync(/*turbopackIgnore: true*/ metaFile, JSON.stringify({ name: links[id].name, type: links[id].type }));
          bytes = fetched;
        }
      }
      if (bytes) {
        const meta = readJson<Meta>(metaFile) ?? index?.meta[id] ?? tx.receipts?.find((r) => r.id === id) ?? { name: id, type: "" };
        files.push({ id, name: meta.name, type: meta.type, bytes });
      } else failed++;
    }
    for (const m of manual[tx.id] ?? []) {
      const kept = readManual(dir, year, month, m.id);
      if (kept) files.push({ id: m.id, name: kept.meta.name, type: kept.meta.type, bytes: kept.bytes });
      else failed++;
    }
    const knownLine = known(tx) !== undefined || (!enabled && hasManual);
    byLine[tx.id] = { status: files.length || ids.length ? "attached" : lost ? "lost" : knownLine ? "missing" : "unknown", files, failed };
  }
  return { byLine, problem };
}

export interface StatementFile {
  /** Account name, empty when Qonto did not say. */
  account: string;
  main: boolean;
  bytes: Uint8Array;
}

export interface MonthStatements {
  files: StatementFile[];
  /**
   * Why there is none: Qonto not configured, the month not over yet, Qonto has none (yet), the key may
   * not read statements, or Qonto failed. Null when the files are there.
   */
  problem: "disabled" | "notOver" | "none" | "denied" | "error" | null;
}

/**
 * Qonto's official bank statements (relevés) of a month, for the month ZIP. Downloaded once next to
 * the receipts (statements/<id>.pdf, with a small index), so a later ZIP needs no Qonto call.
 * Never throws.
 */
export async function monthStatements(
  year: number,
  month: number,
  opts: { dir?: string; now?: Date; load?: (y: number, m: number) => Promise<QontoStatement[]>; enabled?: boolean } = {},
): Promise<MonthStatements> {
  const base = opts.dir ?? companyReceiptsDir();
  const dir = path.join(/*turbopackIgnore: true*/ base, "statements");
  const ym = `${year}-${String(month).padStart(2, "0")}`;
  // Statements exist once the month is over (Paris time).
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(opts.now ?? new Date());
  if (today.slice(0, 7) <= ym) return { files: [], problem: "notOver" };
  const indexFile = path.join(/*turbopackIgnore: true*/ dir, `index-${ym}.json`);
  type Saved = { id: string; account: string; main: boolean }[];
  const read = (list: Saved): StatementFile[] | null => {
    const out: StatementFile[] = [];
    for (const s of list) {
      const f = path.join(/*turbopackIgnore: true*/ dir, `${s.id}.pdf`);
      if (!SAFE_ID.test(s.id) || !fs.existsSync(/*turbopackIgnore: true*/ f)) return null;
      out.push({ account: s.account, main: s.main, bytes: new Uint8Array(fs.readFileSync(/*turbopackIgnore: true*/ f)) });
    }
    return out;
  };
  const saved = readJson<Saved>(indexFile);
  const onDisk = saved && saved.length ? read(saved) : null;
  if (onDisk) return { files: onDisk, problem: null };
  if (!(opts.enabled ?? qontoEnabled())) return { files: [], problem: "disabled" };
  try {
    const list = (await (opts.load ?? fetchStatements)(year, month)).filter((s) => SAFE_ID.test(s.id));
    if (!list.length) return { files: [], problem: "none" };
    fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
    for (const s of list) {
      const bytes = await download(s.url);
      if (!bytes) return { files: [], problem: "error" };
      fs.writeFileSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ dir, `${s.id}.pdf`), bytes);
    }
    const index: Saved = list.map((s) => ({ id: s.id, account: s.account, main: s.main }));
    fs.writeFileSync(/*turbopackIgnore: true*/ indexFile, JSON.stringify(index));
    return { files: read(index) ?? [], problem: null };
  } catch (err) {
    console.error(`[statements] ${ym}: ${err instanceof Error ? err.message : "error"}`);
    return { files: [], problem: err instanceof QontoError && err.code === "auth" ? "denied" : "error" };
  }
}
