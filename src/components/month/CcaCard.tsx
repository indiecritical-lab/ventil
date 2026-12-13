"use client";

import { eur } from "@/lib/format";
import { useT } from "../layout/LangProvider";
import { Card, InfoTip, cx } from "../ui";

/**
 * Shareholder current account (CCA) tally for the selected month. Tracking only:
 * nothing here changes the pocket transfers.
 */
export function CcaCard({
  before,
  ccaIn,
  ccaOut,
  after,
  available,
  laterLow,
}: {
  before: number;
  ccaIn: number;
  ccaOut: number;
  after: number;
  available: number;
  laterLow: number;
}) {
  const t = useT();
  const overdrawn = after < 0;
  return (
    <Card className="p-4 text-sm text-zinc-600 dark:text-zinc-400">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="inline-flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
            <span className="h-2 w-2 rounded-full bg-zinc-400" aria-hidden />
            {t.ccaTitle}
            <InfoTip>{t.ccaInfo}</InfoTip>
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">{t.ccaAvailable(eur(Math.max(0, available)))}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-zinc-500">{t.ccaAfter}</p>
          <p
            className={cx(
              "text-base font-semibold tabular-nums",
              overdrawn ? "text-red-600 dark:text-red-400" : "text-zinc-700 dark:text-zinc-300",
            )}
          >
            {eur(after)}
          </p>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-0.5 text-xs tabular-nums sm:max-w-xs">
        <dt className="text-zinc-500">{t.ccaBefore}</dt>
        <dd className="text-right">{eur(before)}</dd>
        <dt className="text-zinc-500">{t.ccaIn}</dt>
        <dd className="text-right">+{eur(ccaIn)}</dd>
        <dt className="text-zinc-500">{t.ccaOut}</dt>
        <dd className={cx("text-right", overdrawn && "font-medium text-red-600 dark:text-red-400")}>−{eur(ccaOut)}</dd>
        <dt className="font-medium">{t.ccaAfter}</dt>
        <dd className={cx("text-right font-medium", overdrawn && "text-red-600 dark:text-red-400")}>{eur(after)}</dd>
      </dl>

      {overdrawn && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {t.ccaOverdrawn(eur(Math.max(0, available)))}
        </p>
      )}
      {!overdrawn && laterLow < 0 && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {t.ccaLaterWarn(eur(laterLow))}
        </p>
      )}
    </Card>
  );
}
