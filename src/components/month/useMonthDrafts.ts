import { useStorageKey } from "../layout/CompanyProvider";
import type { Draft } from "./month-form";
import { readStoredJson, removeStored, writeStored } from "@/lib/browser-store";

/** Unsaved month edits kept in this browser, one per company and month. */
export function useMonthDrafts() {
  const base = useStorageKey("ventil.draft");
  const key = (year: number, month: number) => `${base}.${year}-${month}`;
  return {
    read(year: number, month: number): Draft | null {
      return readStoredJson<Draft>(key(year, month));
    },
    write(year: number, month: number, draft: Draft) {
      writeStored(key(year, month), JSON.stringify(draft));
    },
    drop(year: number, month: number) {
      removeStored(key(year, month));
    },
  };
}
