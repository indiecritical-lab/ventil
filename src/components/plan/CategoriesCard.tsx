"use client";

import { useState } from "react";
import type { Entry } from "@/lib/server/db";
import { categoryBreakdown, categoryEstimate, categoryLabel, type CategoryRow } from "@/lib/categories";
import { eur, pct } from "@/lib/format";
import { useLang, useT } from "../layout/LangProvider";
import { Card, InfoTip } from "../ui";
import { LOCALES } from "@/lib/i18n";
import { round2 } from "@/lib/money";

/** Yearly expenses HT by category, from the categories the bank import stored on each month. */
export function CategoriesCard({ entries }: { entries: Entry[] }) {
  const t = useT();
  const { lang } = useLang();
  const short = (m: number) => new Date(Date.UTC(2026, m - 1, 15)).toLocaleString(LOCALES[lang], { month: "short", timeZone: "UTC" });
  // Saved years, plus the years after the last saved one up to two years ahead (estimated), as in the projection.
  const saved = Array.from(new Set(entries.map((e) => e.year)));
  const current = new Date().getFullYear();
  const lastYear = saved.length ? Math.max(...saved) : current;
  const years = [...saved];
  for (let y = lastYear + 1; y <= Math.max(current, lastYear) + 2; y++) years.push(y);
  years.sort((a, b) => b - a);
  const [year, setYear] = useState(saved.includes(current) ? current : lastYear);
  const [showMonths, setShowMonths] = useState(false);
  if (!saved.length) return null;
  const estimate = year > lastYear ? categoryEstimate(entries as CategoryRow[], year) : null;
  const { total, lines } = estimate ?? categoryBreakdown(entries as CategoryRow[], year);
  const savedMonths = estimate ? Array.from({ length: 12 }, (_, i) => i + 1) : entries.filter((e) => e.year === year).map((e) => e.month);
  const monthLabel = (m: { year: number; month: number }) => `${t.monthsShort[m.month - 1]} ${m.year}`;
  const max = Math.max(0, ...lines.map((l) => l.total));

  return (
    <Card>
      <div className="flex items-start justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-1.5 font-semibold">
            {t.catTitle(year)}
            <InfoTip>{t.catInfo}</InfoTip>
            {estimate && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                {t.projEstimateBadge}
              </span>
            )}
          </h2>
          <p className="text-sm text-zinc-500">
            {estimate
              ? t.catSubtitleEstimate(
                  eur(total),
                  estimate.basis.length,
                  monthLabel(estimate.basis[estimate.basis.length - 1]),
                  monthLabel(estimate.basis[0]),
                )
              : t.catSubtitle(eur(total))}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {lines.length > 0 && (
            <button
              type="button"
              onClick={() => setShowMonths((v) => !v)}
              className="rounded-xl px-3 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {showMonths ? t.catHideMonths : t.catShowMonths}
            </button>
          )}
          <select
            aria-label={t.year}
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="shrink-0 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y > lastYear ? `${y} (${t.projEstimateOption})` : y}
              </option>
            ))}
          </select>
        </div>
      </div>
      {lines.length === 0 ? (
        <p className="border-t border-zinc-200 px-5 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800">{t.catEmpty}</p>
      ) : (
        <div className="relative overflow-x-auto border-t border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-xs text-zinc-500">
              <tr className="border-b border-zinc-200 dark:border-zinc-800">
                <th className="px-5 py-2 text-left font-medium">
                  <span className="sr-only">{t.catLabel}</span>
                </th>
                {showMonths ? (
                  savedMonths.map((m) => (
                    <th key={m} className="px-2 py-2 text-right font-medium">
                      {short(m)}
                    </th>
                  ))
                ) : (
                  <>
                    <th className="hidden px-3 py-2 sm:table-cell" />
                    <th className="px-3 py-2 text-right font-medium">{t.catShare}</th>
                    <th className="px-3 py-2 text-right font-medium">{t.catPerMonth}</th>
                  </>
                )}
                <th className="px-5 py-2 text-right font-medium">{t.catTotal}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td
                    className={l.key === "uncategorized" ? "px-5 py-2 italic text-zinc-500" : "px-5 py-2 text-zinc-700 dark:text-zinc-200"}
                  >
                    {categoryLabel(t.cat, l.key)}
                  </td>
                  {showMonths ? (
                    savedMonths.map((m) => (
                      <td key={m} className="px-2 py-2 text-right text-xs">
                        {l.months[m - 1] ? eur(l.months[m - 1]) : "—"}
                      </td>
                    ))
                  ) : (
                    <>
                      <td className="hidden w-1/3 px-3 py-2 sm:table-cell">
                        <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800">
                          <div
                            className="h-2 rounded-full bg-emerald-500"
                            style={{ width: `${max > 0 ? Math.max(0, (l.total / max) * 100) : 0}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-500">{pct(Math.round(l.share * 1000) / 1000)}</td>
                      <td className="px-3 py-2 text-right text-zinc-500">{eur(round2(l.total / Math.max(1, savedMonths.length)))}</td>
                    </>
                  )}
                  <td className="px-5 py-2 text-right font-medium">{eur(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
