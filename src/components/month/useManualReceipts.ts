"use client";

import { useCallback, useEffect, useState } from "react";
import type { ManualIndex, ManualMeta } from "@/lib/bank/manual-receipts";

/** Largest file sent (the server refuses more): see MANUAL_MAX_BYTES. */
const MAX_BYTES = 10 * 1024 * 1024;

export type ReceiptProblem = "too_large" | "format" | "too_many" | "error";

export interface ManualReceipts {
  files: ManualIndex;
  /** Line ids with an upload in progress. */
  busy: Record<string, boolean>;
  /** Last problem per line, cleared by the next action on it. */
  problems: Record<string, ReceiptProblem>;
  add: (line: string, files: FileList | File[]) => Promise<void>;
  remove: (line: string, id: string) => Promise<void>;
  href: (id: string) => string;
}

/** The receipts attached by hand to a month's bank lines, and the calls that add and remove them. */
export function useManualReceipts(year: number, month: number): ManualReceipts {
  const [files, setFiles] = useState<ManualIndex>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [problems, setProblems] = useState<Record<string, ReceiptProblem>>({});
  const base = `/api/receipts?year=${year}&month=${month}`;

  useEffect(() => {
    let live = true;
    fetch(base, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { lines: {} }))
      .then((d: { lines?: ManualIndex }) => live && setFiles(d.lines ?? {}))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [base]);

  const setProblem = (line: string, p: ReceiptProblem | null) =>
    setProblems((all) => {
      const next = { ...all };
      if (p) next[line] = p;
      else delete next[line];
      return next;
    });

  const add = useCallback(
    async (line: string, list: FileList | File[]) => {
      setProblem(line, null);
      setBusy((b) => ({ ...b, [line]: true }));
      try {
        for (const file of Array.from(list)) {
          if (file.size > MAX_BYTES) {
            setProblem(line, "too_large");
            continue;
          }
          const res = await fetch(`${base}&line=${encodeURIComponent(line)}&name=${encodeURIComponent(file.name)}`, {
            method: "POST",
            body: file,
          });
          const data = (await res.json().catch(() => ({}))) as { file?: ManualMeta; error?: string };
          if (res.ok && data.file) {
            const meta = data.file;
            setFiles((all) => ({ ...all, [line]: [...(all[line] ?? []), meta] }));
          } else {
            const e = data.error;
            setProblem(line, e === "too_large" || e === "format" || e === "too_many" ? e : "error");
            if (e === "too_many") break;
          }
        }
      } catch {
        setProblem(line, "error");
      } finally {
        setBusy((b) => ({ ...b, [line]: false }));
      }
    },
    [base],
  );

  const remove = useCallback(
    async (line: string, id: string) => {
      setProblem(line, null);
      try {
        const res = await fetch(`${base}&line=${encodeURIComponent(line)}&file=${encodeURIComponent(id)}`, { method: "DELETE" });
        if (!res.ok && res.status !== 404) throw new Error();
        setFiles((all) => {
          const rest = (all[line] ?? []).filter((f) => f.id !== id);
          const next = { ...all };
          if (rest.length) next[line] = rest;
          else delete next[line];
          return next;
        });
      } catch {
        setProblem(line, "error");
      }
    },
    [base],
  );

  const href = useCallback((id: string) => `${base}&file=${encodeURIComponent(id)}`, [base]);

  return { files, busy, problems, add, remove, href };
}
