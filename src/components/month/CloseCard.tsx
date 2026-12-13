"use client";

import { useEffect, useState } from "react";
import { useT } from "../layout/LangProvider";
import { Card, cx, linkButtonClass, primaryButtonClass } from "../ui";
import type { Step } from "./MonthSteps";
import { readStored, writeStored } from "@/lib/browser-store";

const RECEIPTS_KEY = "ventil.pdfReceipts";

const secondaryButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-200 px-4 py-2 text-sm font-medium transition hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800";

/** Step 3: what is left to do for the month, and its ZIP and PDF exports once it is saved. */
export function CloseCard({
  year,
  month,
  saved,
  dirty,
  transfersDone,
  transfersLine,
  lineCount,
  savedLineCount,
  onStep,
}: {
  year: number;
  month: number;
  saved: boolean;
  dirty: boolean;
  transfersDone: boolean;
  transfersLine: string;
  /** Bank lines of the month as shown (saved or just imported), and as saved. */
  lineCount: number;
  savedLineCount: number;
  onStep: (step: Step) => void;
}) {
  const t = useT();
  // Receipts in the month PDF: on by default, remembered in this browser.
  const [withReceipts, setWithReceipts] = useState(true);
  useEffect(() => setWithReceipts(readStored(RECEIPTS_KEY) !== "0"), []);
  const toggleReceipts = (on: boolean) => {
    setWithReceipts(on);
    writeStored(RECEIPTS_KEY, on ? "1" : "0");
  };
  return (
    <Card className="p-5">
      <h2 className="font-medium">{t.closeTitle}</h2>
      <ul className="mt-4 space-y-2 text-sm">
        <li className="flex items-center gap-2">
          <StatusDot ok={saved && !dirty} />
          {!saved ? t.closeNotSaved : dirty ? t.closeDirty : t.closeSaved}
          {(!saved || dirty) && (
            <button type="button" onClick={() => onStep(1)} className={linkButtonClass}>
              {t.stepEnter}
            </button>
          )}
        </li>
        <li className="flex items-center gap-2">
          <StatusDot ok={transfersDone} />
          {transfersLine}
          {!transfersDone && (
            <button type="button" onClick={() => onStep(2)} className={linkButtonClass}>
              {t.stepTransfer}
            </button>
          )}
        </li>
      </ul>
      {saved && (
        <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <p className="mb-3 text-xs text-zinc-500">{t.closePdfHelp}</p>
          <div className="flex flex-wrap items-center gap-2">
            {savedLineCount > 0 && (
              <a
                href={`/api/export/month?year=${year}&month=${month}&format=zip${withReceipts ? "&receipts=1" : ""}`}
                title={dirty ? t.monthPdfDirty : t.monthZipHelp}
                className={primaryButtonClass}
              >
                {t.monthZip}
              </a>
            )}
            <a
              href={`/api/export/month?year=${year}&month=${month}${withReceipts && lineCount ? "&receipts=1" : ""}`}
              title={dirty ? t.monthPdfDirty : undefined}
              className={savedLineCount > 0 ? secondaryButtonClass : primaryButtonClass}
            >
              {t.monthPdf}
            </a>
          </div>
          {lineCount > 0 && (
            <label title={t.monthPdfReceiptsHelp} className="mt-3 flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
              <input
                type="checkbox"
                checked={withReceipts}
                onChange={(e) => toggleReceipts(e.target.checked)}
                className="accent-emerald-600"
              />
              {t.monthPdfReceipts}
            </label>
          )}
          {dirty && <p className="mt-2 text-xs text-zinc-500">{t.monthPdfDirty}</p>}
        </div>
      )}
    </Card>
  );
}

function StatusDot({ ok }: { ok: boolean }) {
  return (
    <span
      className={cx(
        "grid h-4 w-4 shrink-0 place-items-center rounded-full",
        ok ? "bg-emerald-600 text-white" : "border border-zinc-300 dark:border-zinc-600",
      )}
      aria-hidden
    >
      {ok && (
        <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-2.5 w-2.5">
          <path d="M2 5.2 4.2 7.4 8 3" />
        </svg>
      )}
    </span>
  );
}
