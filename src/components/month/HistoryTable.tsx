"use client";

import { useEffect, useState } from "react";
import { cumulate, type Settings } from "@/lib/pockets";
import { cashCarry } from "@/lib/planning/balances";
import type { Entry } from "@/lib/server/db";
import { eur } from "@/lib/format";
import { monthLabel } from "@/lib/i18n";
import { useT } from "../layout/LangProvider";
import { Card, cx, linkButtonClass } from "../ui";

export function HistoryTable({
  entries,
  businessStart = "",
  ccaOpening = 0,
  mainOpening,
  selected,
  onSelect,
  onDelete,
}: {
  entries: Entry[];
  /** YYYY-MM: years before it are not offered. */
  businessStart?: string;
  ccaOpening?: number;
  mainOpening?: Settings["mainOpening"];
  selected: { year: number; month: number };
  onSelect: (year: number, month: number) => void;
  onDelete: (year: number, month: number) => Promise<void>;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState<string | null>(null);
  const allRows = cumulate(entries, ccaOpening);
  const showCca = ccaOpening !== 0 || entries.some((e) => e.ccaIn || e.ccaOut);
  // One year at a time, newest first; follows the month loaded at the top of the page.
  const startYear = businessStart ? Number(businessStart.slice(0, 4)) : 0;
  const years = Array.from(new Set(allRows.map((c) => c.row.year)))
    .filter((y) => y >= startYear)
    .sort((a, b) => b - a);
  const pickYear = (y: number) => (years.includes(y) ? y : (years[0] ?? y));
  const [viewYear, setViewYear] = useState(() => pickYear(selected.year));
  useEffect(() => setViewYear(pickYear(selected.year)), [selected.year]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownYear = pickYear(viewYear);
  const yearIdx = years.indexOf(shownYear);
  const rows = allRows.filter((c) => c.row.year === shownYear);
  // The totals are running totals: show where things stood at the end of the year on screen.
  const last = allRows.filter((c) => c.row.year <= shownYear).at(-1);
  const isLatestYear = yearIdx <= 0;
  const carry = cashCarry(entries, mainOpening);
  const cashAt = (y: number, m: number) => carry.get(`${y}-${m}`)?.closing;
  const lastCash = last ? cashAt(last.row.year, last.row.month) : undefined;
  const mainSet = !!mainOpening?.month && lastCash !== undefined;

  function deleteControl(year: number, month: number) {
    return confirming === `${year}-${month}` ? (
      <span className="inline-flex gap-1">
        <button
          type="button"
          onClick={async () => {
            await onDelete(year, month);
            setConfirming(null);
          }}
          className="rounded-lg bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
        >
          {t.delete}
        </button>
        <button
          type="button"
          onClick={() => setConfirming(null)}
          className="rounded-lg px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          {t.cancel}
        </button>
      </span>
    ) : (
      <button
        type="button"
        onClick={() => setConfirming(`${year}-${month}`)}
        aria-label={t.deleteAria(monthLabel(t, year, month))}
        className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-zinc-800"
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden>
          <path
            fillRule="evenodd"
            d="M8 2a1 1 0 0 0-1 1v1H4a1 1 0 0 0 0 2h.1l.8 10.1A2 2 0 0 0 6.9 18h6.2a2 2 0 0 0 2-1.9L15.9 6h.1a1 1 0 1 0 0-2h-3V3a1 1 0 0 0-1-1H8Zm1 2h2V4H9Zm-2.9 2h7.8l-.8 10H6.9l-.8-10Z"
            clipRule="evenodd"
          />
        </svg>
      </button>
    );
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="font-semibold">{t.logTitle}</h2>
          <p className="text-sm text-zinc-500">{t.logSubtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          {years.length > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setViewYear(years[yearIdx + 1])}
                disabled={yearIdx >= years.length - 1}
                aria-label={t.prevYear}
                className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-zinc-800"
              >
                ‹
              </button>
              <select
                aria-label={t.year}
                value={shownYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setViewYear(years[yearIdx - 1])}
                disabled={yearIdx <= 0}
                aria-label={t.nextYear}
                className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-zinc-800"
              >
                ›
              </button>
            </div>
          )}
          <a
            href="/api/export"
            className={cx(
              "inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium transition hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800",
              !entries.length && "pointer-events-none opacity-40",
            )}
            aria-disabled={!entries.length}
            download
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden>
              <path d="M10 2a1 1 0 0 1 1 1v7.6l2.3-2.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 1.4-1.4L9 10.6V3a1 1 0 0 1 1-1ZM4 15a1 1 0 0 1 1 1v1h10v-1a1 1 0 1 1 2 0v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1a1 1 0 0 1 1-1Z" />
            </svg>
            {t.exportCsv}
          </a>
        </div>
      </div>
      {last && !isLatestYear && <p className="-mt-2 px-5 pb-3 text-xs text-zinc-500">{t.logTotalsAt(shownYear)}</p>}

      {last && (
        <div
          className={cx(
            "grid grid-cols-2 gap-px border-y border-zinc-200 bg-zinc-200 max-sm:[&>*:last-child:nth-child(odd)]:col-span-2 dark:border-zinc-800 dark:bg-zinc-800",
            showCca ? "sm:grid-cols-3 lg:grid-cols-6" : "sm:grid-cols-5",
          )}
        >
          {[
            [t.urssafSaved, last.urssafSaved, "text-urssaf", t.urssafSavedHelp],
            [t.debitsPaid, last.urssafDebitsPaid, "", t.debitsPaidHelp],
            [
              t.buffer,
              last.urssafBuffer,
              last.urssafBuffer < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400",
              t.bufferHelp,
            ],
            [t.otherSaved, last.tvaTotal + last.isCfeTotal, "", t.otherSavedHelp],
            mainSet
              ? [
                  t.cashClosingCard,
                  lastCash!,
                  lastCash! < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400",
                  t.cashClosingHelp,
                ]
              : [
                  t.spendableSaved,
                  last.spendableTotal,
                  last.spendableTotal < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400",
                  t.spendableSavedHelp,
                ],
            ...(showCca
              ? [[t.ccaBalanceCard, last.ccaBalance, last.ccaBalance < 0 ? "text-red-600 dark:text-red-400" : "", t.ccaBalanceHelp]]
              : []),
          ].map(([label, value, color, help]) => (
            <div key={label as string} className="bg-white px-5 py-3 dark:bg-zinc-900" title={help as string}>
              <p className="text-xs text-zinc-500">{label}</p>
              <p className={cx("mt-0.5 text-lg font-semibold tabular-nums", color as string)}>{eur(value as number)}</p>
              <p className="mt-0.5 text-xs text-zinc-400">{help}</p>
            </div>
          ))}
        </div>
      )}

      {entries.length === 0 ? (
        <div className="space-y-2 border-t border-zinc-200 px-5 py-10 text-center text-sm text-zinc-500 dark:border-zinc-800">
          <p>{t.emptyLog}</p>
          <p>
            <a href="/plan#backups" className={linkButtonClass}>
              {t.emptyLogRestore}
            </a>
          </p>
        </div>
      ) : (
        <>
          {/* Phones: one compact card per month instead of the wide table. */}
          <ul
            key={`m-${shownYear}`}
            className="animate-fade divide-y divide-zinc-100 border-t border-zinc-200 sm:hidden dark:divide-zinc-800/60 dark:border-zinc-800"
          >
            {[...rows].reverse().map((c) => {
              const e = c.row;
              const isSel = e.year === selected.year && e.month === selected.month;
              return (
                <li key={`${e.year}-${e.month}`} className={cx("px-4 py-3", isSel && "bg-emerald-50/60 dark:bg-emerald-950/30")}>
                  <div className="flex items-start gap-2">
                    <button type="button" onClick={() => onSelect(e.year, e.month)} className="min-w-0 flex-1 text-left">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-medium">
                          {monthLabel(t, e.year, e.month)}
                          {e.note && <span className="ml-1.5 text-xs font-normal text-zinc-400">✎</span>}
                        </span>
                        <span
                          className={cx(
                            "font-semibold tabular-nums",
                            e.spendable < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400",
                          )}
                        >
                          {eur(e.spendable)}
                        </span>
                      </span>
                      {cashAt(e.year, e.month) !== undefined && (
                        <span className="mt-0.5 block text-right text-xs tabular-nums text-zinc-500">
                          {t.colCashClosing} {eur(cashAt(e.year, e.month)!)}
                        </span>
                      )}
                      <span className="mt-1.5 grid grid-cols-3 gap-2 text-xs tabular-nums">
                        {(
                          [
                            ["TVA", e.tvaPocket, "text-tva"],
                            ["URSSAF", e.urssafPocket, "text-urssaf"],
                            ["IS & CFE", e.isCfePocket, "text-iscfe"],
                          ] as const
                        ).map(([label, value, color]) => (
                          <span key={label}>
                            <span className={cx("block text-[11px] font-medium", color)}>{label}</span>
                            {eur(value)}
                          </span>
                        ))}
                      </span>
                      <span className="mt-1.5 block text-xs text-zinc-500">
                        {t.colRevenue} {eur(e.revenue.ttc)} · {t.colBuffer} {eur(c.urssafBuffer)}
                        {showCca && ` · CCA ${eur(c.ccaBalance)}`}
                      </span>
                    </button>
                    <span className="shrink-0">{deleteControl(e.year, e.month)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="relative hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[56rem] text-sm tabular-nums">
              <thead className="text-xs text-zinc-500">
                <tr className="border-b border-zinc-200 dark:border-zinc-800">
                  <th className="px-5 py-2 text-left font-medium">{t.colMonth}</th>
                  <th className="px-3 py-2 text-right font-medium">{t.colRevenue}</th>
                  <th className="px-3 py-2 text-right font-medium">TVA</th>
                  <th className="px-3 py-2 text-right font-medium">URSSAF</th>
                  <th className="px-3 py-2 text-right font-medium">IS & CFE</th>
                  <th className="px-3 py-2 text-right font-medium">{t.colSpendable}</th>
                  <th className="px-3 py-2 text-right font-medium">{t.colCashClosing}</th>
                  <th className="px-3 py-2 text-right font-medium">{t.colDebit}</th>
                  <th className="px-3 py-2 text-right font-medium">{t.colSaved}</th>
                  <th className="px-3 py-2 text-right font-medium">{t.colPaid}</th>
                  <th className="px-3 py-2 text-right font-medium">{t.colBuffer}</th>
                  {showCca && (
                    <>
                      <th className="px-3 py-2 text-right font-medium">{t.colCcaIn}</th>
                      <th className="px-3 py-2 text-right font-medium">{t.colCcaOut}</th>
                      <th className="px-3 py-2 text-right font-medium">{t.colCcaBalance}</th>
                    </>
                  )}
                  <th className="px-5 py-2">
                    <span className="sr-only">{t.actions}</span>
                  </th>
                </tr>
              </thead>
              <tbody key={shownYear} className="animate-fade">
                {[...rows].reverse().map((c) => {
                  const e = c.row;
                  const key = `${e.year}-${e.month}`;
                  const isSel = e.year === selected.year && e.month === selected.month;
                  return (
                    <tr
                      key={key}
                      onClick={() => onSelect(e.year, e.month)}
                      className={cx(
                        "cursor-pointer border-b border-zinc-100 transition last:border-0 hover:bg-zinc-50 dark:border-zinc-800/60 dark:hover:bg-zinc-800/40",
                        isSel && "bg-emerald-50/60 dark:bg-emerald-950/30",
                      )}
                    >
                      <td className="whitespace-nowrap px-5 py-2.5 font-medium">
                        {t.monthsShort[e.month - 1]} {e.year}
                        {e.note && (
                          <span className="ml-2 text-xs font-normal text-zinc-400" title={e.note}>
                            ✎
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">{eur(e.revenue.ttc)}</td>
                      <td className="px-3 py-2.5 text-right">{eur(e.tvaPocket)}</td>
                      <td className="px-3 py-2.5 text-right">{eur(e.urssafPocket)}</td>
                      <td className="px-3 py-2.5 text-right">{eur(e.isCfePocket)}</td>
                      <td className={cx("px-3 py-2.5 text-right", e.spendable < 0 && "text-red-600 dark:text-red-400")}>
                        {eur(e.spendable)}
                      </td>
                      <td
                        className={cx(
                          "px-3 py-2.5 text-right font-medium",
                          (cashAt(e.year, e.month) ?? 0) < 0 && "text-red-600 dark:text-red-400",
                        )}
                      >
                        {cashAt(e.year, e.month) === undefined ? "—" : eur(cashAt(e.year, e.month)!)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-zinc-500">{e.urssafDebitPaid ? eur(e.urssafDebitPaid) : "—"}</td>
                      <td className="px-3 py-2.5 text-right">{eur(c.urssafSaved)}</td>
                      <td className="px-3 py-2.5 text-right">{eur(c.urssafDebitsPaid)}</td>
                      <td className={cx("px-3 py-2.5 text-right font-medium", c.urssafBuffer < 0 && "text-red-600 dark:text-red-400")}>
                        {eur(c.urssafBuffer)}
                      </td>
                      {showCca && (
                        <>
                          <td className="px-3 py-2.5 text-right text-zinc-500">{e.ccaIn ? `+${eur(e.ccaIn)}` : "—"}</td>
                          <td className="px-3 py-2.5 text-right text-zinc-500">{e.ccaOut ? `−${eur(e.ccaOut)}` : "—"}</td>
                          <td className={cx("px-3 py-2.5 text-right font-medium", c.ccaBalance < 0 && "text-red-600 dark:text-red-400")}>
                            {eur(c.ccaBalance)}
                          </td>
                        </>
                      )}
                      <td className="px-5 py-2.5 text-right" onClick={(ev) => ev.stopPropagation()}>
                        {deleteControl(e.year, e.month)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
