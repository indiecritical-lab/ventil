import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { receiptKind } from "../export/receipt-image";

/**
 * Receipts (justificatifs) the user attaches by hand to a bank line, for lines imported from a CSV
 * (no Qonto attachment) or any line whose receipt is missing. Kept next to the Qonto receipts, in
 * <receipts folder>/manual/: one file per receipt, named by a random id, and one small index per month
 * (line id -> files). They go into the month PDF and ZIP like Qonto's.
 */

/** Largest file accepted: the proxy reads request bodies up to 10 MB. */
export const MANUAL_MAX_BYTES = 10 * 1024 * 1024;
/** Files per line, so a slip of the mouse can't fill the disk. */
export const MANUAL_MAX_PER_LINE = 10;
const LINE_ID = /^[\x21-\x7e]{1,120}$/;
const FILE_ID = /^m[0-9a-f]{24}$/;

export interface ManualMeta {
  id: string;
  name: string;
  type: string;
  size: number;
}

/** Line id -> its manual receipts, for one month. */
export type ManualIndex = Record<string, ManualMeta[]>;

export type ManualError = "line" | "empty" | "too_large" | "format" | "too_many" | "not_found";

export class ManualReceiptError extends Error {
  constructor(public code: ManualError) {
    super(code);
  }
}

const manualDir = (base: string) => path.join(/*turbopackIgnore: true*/ base, "manual");
const indexFile = (base: string, year: number, month: number) =>
  path.join(/*turbopackIgnore: true*/ manualDir(base), `index-${year}-${String(month).padStart(2, "0")}.json`);

const TYPES = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png" } as const;

/** A file name safe to keep and show: no path, no control characters, 120 characters at most. */
function cleanName(name: string, kind: keyof typeof TYPES): string {
  const base = (name.split(/[\\/]/).pop() ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 120);
  return base || `justificatif.${kind}`;
}

export function listManual(base: string, year: number, month: number): ManualIndex {
  try {
    const raw = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ indexFile(base, year, month), "utf8")) as ManualIndex;
    const out: ManualIndex = {};
    for (const [line, files] of Object.entries(raw)) {
      const ok = Array.isArray(files) ? files.filter((f) => f && FILE_ID.test(f.id)) : [];
      if (LINE_ID.test(line) && ok.length) out[line] = ok;
    }
    return out;
  } catch {
    return {};
  }
}

function writeIndex(base: string, year: number, month: number, index: ManualIndex) {
  const file = indexFile(base, year, month);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(index), { mode: 0o600 });
  fs.renameSync(/*turbopackIgnore: true*/ tmp, file);
}

/** Keeps a receipt for a line. PDF, JPEG or PNG only (read from the bytes, not the name). */
export function addManual(base: string, year: number, month: number, line: string, name: string, bytes: Uint8Array): ManualMeta {
  if (!LINE_ID.test(line)) throw new ManualReceiptError("line");
  if (!bytes.length) throw new ManualReceiptError("empty");
  if (bytes.length > MANUAL_MAX_BYTES) throw new ManualReceiptError("too_large");
  const kind = receiptKind(bytes);
  if (kind === "other") throw new ManualReceiptError("format");
  const index = listManual(base, year, month);
  const files = index[line] ?? [];
  if (files.length >= MANUAL_MAX_PER_LINE) throw new ManualReceiptError("too_many");
  fs.mkdirSync(/*turbopackIgnore: true*/ manualDir(base), { recursive: true, mode: 0o700 });
  const meta: ManualMeta = {
    id: `m${crypto.randomBytes(12).toString("hex")}`,
    name: cleanName(name, kind),
    type: TYPES[kind],
    size: bytes.length,
  };
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ manualDir(base), meta.id), bytes, { mode: 0o600 });
  index[line] = [...files, meta];
  writeIndex(base, year, month, index);
  return meta;
}

/** Removes one receipt of a line (the file too). */
export function removeManual(base: string, year: number, month: number, line: string, id: string): void {
  if (!LINE_ID.test(line) || !FILE_ID.test(id)) throw new ManualReceiptError("not_found");
  const index = listManual(base, year, month);
  const files = index[line] ?? [];
  if (!files.some((f) => f.id === id)) throw new ManualReceiptError("not_found");
  const rest = files.filter((f) => f.id !== id);
  if (rest.length) index[line] = rest;
  else delete index[line];
  writeIndex(base, year, month, index);
  fs.rmSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ manualDir(base), id), { force: true });
}

/** A kept receipt's bytes, when it belongs to that month's index; else null. */
export function readManual(base: string, year: number, month: number, id: string): { meta: ManualMeta; bytes: Uint8Array } | null {
  if (!FILE_ID.test(id)) return null;
  const meta = Object.values(listManual(base, year, month))
    .flat()
    .find((f) => f.id === id);
  if (!meta) return null;
  try {
    return {
      meta,
      bytes: new Uint8Array(fs.readFileSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ manualDir(base), id))),
    };
  } catch {
    return null;
  }
}
