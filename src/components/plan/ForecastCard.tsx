"use client";

import { useStorageKey } from "../layout/CompanyProvider";
import { useEffect, useState } from "react";
import type { Settings } from "@/lib/pockets";
import type { Entry } from "@/lib/server/db";
import type { Invoice } from "@/lib/server/invoices";
import { forecastCash, type ForecastBasis } from "@/lib/planning/forecast";
import { mainBalanceAtStart } from "@/lib/planning/balances";
import { eur } from "@/lib/format";
import { monthLabel } from "@/lib/i18n";
import { useT } from "../layout/LangProvider";
import { deadlineLabel } from "./DeadlineCalendar";
import { Card, InfoTip, NumberInput, Segmented, cx, parseNumber } from "../ui";
import { readStoredJson, writeStored } from "@/lib/browser-store";

const STORE = "ventil.forecast";

/** Spendable cash over the next 3 or 6 months: average months, unpaid invoices and uncovered deadlines. */
export function ForecastCard({
  entries,
  settings,
  invoices,
  today,
}: {
  entries: Entry[];
  settings: Settings;
  invoices: Invoice[];
  today: string;
}) {
  const t = useT();
  const storeKey = useStorageKey(STORE);
  const [count, setCount] = useState(6);
  const [basis, setBasis] = useState<ForecastBasis>("average");
  const [start, setStart] = useState("");

  // Choices survive a reload (this browser only).
  useEffect(() => {
    const s = readStoredJson<{ count?: unknown; basis?: unknown; start?: unknown }>(storeKey);
    if (s?.count === 3 || s?.count === 6) setCount(s.count);
    if (s?.basis === "average" || s?.basis === "invoices") setBasis(s.basis);
    if (typeof s?.start === "string") setStart(s.start);
  }, [storeKey]);
  function remember(patch: Partial<{ count: number; basis: ForecastBasis; start: string }>) {
    writeStored(storeKey, JSON.stringify({ count, basis, start, ...patch }));
  }

  // The main account's balance set in the settings wins over a typed value (kept in this browser only).
  const [ty, tm] = today.split("-").map(Number);
  const fromSettings = mainBalanceAtStart(entries, settings.mainOpening, ty, tm);
  const startValue = fromSettings ?? parseNumber(start);
  const f = forecastCash(entries, settings, invoices, today, count, { start: startValue ?? 0, basis });

  if (!f) {
    return (
      <Card>
        <div className="px-5 py-4">
          <h2 className="font-semibold">{t.fcTitle}</h2>
          <p className="text-sm text-zinc-500">{t.fcEmpty}</p>
        </div>
      </Card>
    );
  }

  const last = f.months[f.months.length - 1];
  const lowest = f.months.reduce((lo, m) => (m.cumulative < lo.cumulative ? m : lo), f.months[0]);
  const topUps = f.months.reduce((s, m) => s + m.topUp, 0);
  const tone = (x: number) => (x < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400");
  const tiles: [string, number, string, string][] = [
    [t.fcEnd(monthLabel(t, last.year, last.month)), last.cumulative, tone(last.cumulative), ""],
    [t.fcLowest, lowest.cumulative, tone(lowest.cumulative), t.fcLowestIn(monthLabel(t, lowest.year, lowest.month))],
    [t.fcTopUps, topUps, topUps > 0 ? "text-amber-600 dark:text-amber-400" : "", t.fcTopUpsHelp],
    [t.fcInvoices, f.invoicedIn, "", t.fcInvoicesHelp(f.invoicedAfter > 0 ? eur(f.invoicedAfter) : "")],
  ];

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="flex items-center gap-1.5 font-semibold">
            {t.fcTitle}
            <InfoTip>{t.fcInfo}</InfoTip>
          </h2>
          <p className="text-sm text-zinc-500">{t.fcSubtitle(count)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label={t.fcBasis}
            options={[
              { value: "average" as const, label: t.fcBasisAverage },
              { value: "invoices" as const, label: t.fcBasisInvoices },
            ]}
            value={basis}
            onChange={(v) => {
              setBasis(v);
              remember({ basis: v });
            }}
          />
          <Segmented
            label={t.fcHorizon}
            options={[3, 6].map((n) => ({ value: n, label: t.fcMonths(n) }))}
            value={count}
            onChange={(v) => {
              setCount(v);
              remember({ count: v });
            }}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 px-5 pb-4 text-sm">
        <label htmlFor="fc-start" className="font-medium text-zinc-700 dark:text-zinc-300">
          {t.fcStart}
        </label>
        {fromSettings !== null ? (
          <>
            <span id="fc-start" className="font-semibold tabular-nums">
              {eur(fromSettings)}
            </span>
            <span className="text-xs text-zinc-500">{t.fcStartFromSettings}</span>
          </>
        ) : (
          <>
            <div className="flex w-40">
              <NumberInput
                id="fc-start"
                value={start}
                onChange={(v) => {
                  setStart(v);
                  remember({ start: v });
                }}
                suffix="€"
                invalid={startValue === null}
              />
            </div>
            <span className="text-xs text-zinc-500">{t.fcStartHelp}</span>
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-px border-y border-zinc-200 bg-zinc-200 dark:border-zinc-800 dark:bg-zinc-800 lg:grid-cols-4">
        {tiles.map(([label, value, color, help]) => (
          <div key={label} className="bg-white px-5 py-3 dark:bg-zinc-900">
            <p className="text-xs text-zinc-500">{label}</p>
            <p className={cx("mt-0.5 text-lg font-semibold tabular-nums", color)}>{eur(value)}</p>
            {help && <p className="mt-0.5 text-xs text-zinc-400">{help}</p>}
          </div>
        ))}
      </div>
      {/* Phones: one block per month instead of the wide table. */}
      <ul className="divide-y divide-zinc-100 sm:hidden dark:divide-zinc-800/60">
        {f.months.map((m) => {
          const pockets = m.pockets.tva + m.pockets.urssaf + m.pockets.isCfe;
          return (
            <li key={`${m.year}-${m.month}`} className="px-4 py-3 text-sm tabular-nums">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium">
                  {monthLabel(t, m.year, m.month)}
                  {m.saved && (
                    <span className="ml-1.5 rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-normal text-zinc-500 dark:bg-zinc-800">
                      {t.fcSaved}
                    </span>
                  )}
                </span>
                <span className={cx("font-semibold", tone(m.cumulative))}>{eur(m.cumulative)}</span>
              </div>
              <dl className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                {(
                  [
                    [t.fcColIn, eur(m.revenueTtc), ""],
                    [t.fcColOut, `−${eur(m.expensesTtc)}`, "text-zinc-500"],
                    [t.fcColPay, `−${eur(m.netPay)}`, "text-zinc-500"],
                    [t.fcColPockets, `−${eur(pockets)}`, "text-zinc-500"],
                    [t.fcColSpendable, eur(m.spendable), cx("font-medium", m.spendable < 0 && "text-red-600 dark:text-red-400")],
                    ...(m.topUp > 0 ? [[t.fcColTopUp, `−${eur(m.topUp)}`, "text-amber-600 dark:text-amber-400"]] : []),
                  ] as [string, string, string][]
                ).map(([label, value, color]) => (
                  <div key={label} className="flex gap-1">
                    <dt className="text-zinc-400">{label}</dt>
                    <dd className={color}>{value}</dd>
                  </div>
                ))}
              </dl>
              {!m.saved && (
                <p className="mt-1 text-[11px] text-zinc-400">
                  {m.revenueFrom === "invoices"
                    ? t.fcFromInvoices(eur(m.invoiced))
                    : m.invoiced > 0
                      ? `${t.fcFromAverage} · ${t.fcFromInvoices(eur(m.invoiced))}`
                      : t.fcFromAverage}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <div className="relative hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[52rem] text-sm tabular-nums">
          <thead className="text-xs text-zinc-500">
            <tr className="border-b border-zinc-200 dark:border-zinc-800">
              <th className="px-5 py-2 text-left font-medium">{t.fcColMonth}</th>
              <th className="px-3 py-2 text-right font-medium">{t.fcColIn}</th>
              <th className="px-3 py-2 text-right font-medium">{t.fcColOut}</th>
              <th className="px-3 py-2 text-right font-medium">{t.fcColPay}</th>
              <th className="px-3 py-2 text-right font-medium">{t.fcColPockets}</th>
              <th className="px-3 py-2 text-right font-medium">{t.fcColSpendable}</th>
              <th className="px-3 py-2 text-right font-medium">{t.fcColTopUp}</th>
              <th className="px-5 py-2 text-right font-medium">{t.fcColCum}</th>
            </tr>
          </thead>
          <tbody>
            {f.months.map((m) => {
              const pockets = m.pockets.tva + m.pockets.urssaf + m.pockets.isCfe;
              const uncovered = m.deadlines.filter((d) => d.short);
              return (
                <tr key={`${m.year}-${m.month}`} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td className="px-5 py-2">
                    <span className="font-medium">{monthLabel(t, m.year, m.month)}</span>
                    {m.saved && (
                      <span className="ml-1.5 rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500 dark:bg-zinc-800">
                        {t.fcSaved}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {eur(m.revenueTtc)}
                    {!m.saved && (
                      <span className="block text-[11px] text-zinc-400">
                        {m.revenueFrom === "invoices"
                          ? t.fcFromInvoices(eur(m.invoiced))
                          : m.invoiced > 0
                            ? `${t.fcFromAverage} · ${t.fcFromInvoices(eur(m.invoiced))}`
                            : t.fcFromAverage}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-500">−{eur(m.expensesTtc)}</td>
                  <td className="px-3 py-2 text-right text-zinc-500">−{eur(m.netPay)}</td>
                  <td className="px-3 py-2 text-right text-zinc-500">−{eur(pockets)}</td>
                  <td className={cx("px-3 py-2 text-right font-medium", m.spendable < 0 && "text-red-600 dark:text-red-400")}>
                    {eur(m.spendable)}
                  </td>
                  <td className="px-3 py-2 text-right" title={uncovered.map((d) => `${deadlineLabel(t, d)} : ${eur(d.amount)}`).join("\n")}>
                    {m.topUp > 0 ? (
                      <span className="text-amber-600 dark:text-amber-400">−{eur(m.topUp)}</span>
                    ) : (
                      <span className="text-zinc-300 dark:text-zinc-600">—</span>
                    )}
                  </td>
                  <td className={cx("px-5 py-2 text-right font-semibold", tone(m.cumulative))}>{eur(m.cumulative)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
