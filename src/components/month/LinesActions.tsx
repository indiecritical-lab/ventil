"use client";

import type { MonthLines } from "@/lib/bank/transactions";
import { useT } from "../layout/LangProvider";
import { cx, linkButtonClass } from "../ui";

/**
 * The bank import button and, under it, the month's imported lines: review them, or start the month
 * over. `pending` is lines applied but not saved yet (null after a reset, undefined when none).
 */
export function LinesActions({
  count,
  pending,
  saved,
  edited,
  error,
  onImport,
  onReview,
  onReset,
}: {
  count: number;
  pending: MonthLines | null | undefined;
  saved: boolean;
  /** The form holds unsaved edits (typed or imported): a month not saved yet can be emptied too. */
  edited: boolean;
  error: boolean;
  onImport: () => void;
  onReview: () => void;
  onReset: () => void;
}) {
  const t = useT();
  return (
    <>
      <button
        type="button"
        onClick={onImport}
        className={cx(
          count || saved || edited ? "mb-2" : "mb-5",
          "flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-600 transition hover:border-emerald-500 hover:text-emerald-700 dark:border-zinc-700 dark:text-zinc-300 dark:hover:text-emerald-400",
        )}
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden>
          <path d="M10.75 2.75a.75.75 0 0 0-1.5 0v8.69L6.53 8.72a.75.75 0 0 0-1.06 1.06l4 4a.75.75 0 0 0 1.06 0l4-4a.75.75 0 1 0-1.06-1.06l-2.72 2.72V2.75Z" />
          <path d="M3.5 12.75a.75.75 0 0 0-1.5 0v2.5A2.75 2.75 0 0 0 4.75 18h10.5A2.75 2.75 0 0 0 18 15.25v-2.5a.75.75 0 0 0-1.5 0v2.5c0 .69-.56 1.25-1.25 1.25H4.75c-.69 0-1.25-.56-1.25-1.25v-2.5Z" />
        </svg>
        {t.importBtn}
      </button>
      {(saved || edited) && !count && (
        <p className="mb-5 text-center text-xs text-zinc-500">
          {pending === null ? t.linesResetDone : saved ? t.linesNone : null}{" "}
          {pending !== null && (
            <button type="button" onClick={onReset} className={linkButtonClass}>
              {t.linesReset}
            </button>
          )}
        </p>
      )}
      {count > 0 && (
        <div className="mb-5 text-center text-xs">
          <button type="button" onClick={onReview} className={linkButtonClass}>
            {t.linesReview(count)}
          </button>
          {pending && <span className="block text-amber-700 dark:text-amber-400">{t.linesPending}</span>}
          {(saved || edited) && (
            <button
              type="button"
              onClick={onReset}
              title={t.linesResetHelp}
              className="mt-1 block w-full text-zinc-500 underline-offset-2 hover:underline"
            >
              {t.linesReset}
            </button>
          )}
          {error && <span className="block text-red-600">{t.saveFailed}</span>}
        </div>
      )}
    </>
  );
}
