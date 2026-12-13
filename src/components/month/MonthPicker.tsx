"use client";

import { monthLabel } from "@/lib/i18n";
import { fromMonthIndex, monthIndex } from "@/lib/months";
import { useT } from "../layout/LangProvider";

const selectClass = "rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950";
const arrowClass = "rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800";

/** Previous / next arrows and month and year lists. Months before `startKey` (business start) can't be picked. */
export function MonthPicker({
  year,
  month,
  years,
  startKey,
  onSelect,
}: {
  year: number;
  month: number;
  years: number[];
  startKey: number | null;
  onSelect: (year: number, month: number) => void;
}) {
  const t = useT();
  const current = monthIndex(year, month);
  const start = startKey !== null ? fromMonthIndex(startKey) : null;
  const atStart = startKey !== null && current <= startKey;
  const shift = (delta: number) => {
    const next = fromMonthIndex(current + delta);
    onSelect(next.year, next.month);
  };
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => shift(-1)}
        disabled={atStart}
        aria-label={t.prevMonth}
        title={atStart && start ? t.beforeStart(monthLabel(t, start.year, start.month)) : undefined}
        className={`${arrowClass} disabled:opacity-30 disabled:hover:bg-transparent`}
      >
        ‹
      </button>
      <select
        aria-label={t.month}
        value={month}
        onChange={(e) => onSelect(year, Number(e.target.value))}
        className={`min-w-0 ${selectClass}`}
      >
        {t.months.map((m, i) => (
          <option key={m} value={i + 1} disabled={startKey !== null && monthIndex(year, i + 1) < startKey}>
            {m}
          </option>
        ))}
      </select>
      <select aria-label={t.year} value={year} onChange={(e) => onSelect(Number(e.target.value), month)} className={selectClass}>
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => shift(1)} aria-label={t.nextMonth} className={arrowClass}>
        ›
      </button>
    </div>
  );
}
