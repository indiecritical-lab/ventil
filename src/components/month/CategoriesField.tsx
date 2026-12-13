"use client";

import { CATEGORY_MAX_LENGTH, categoryLabel, cleanCategories, type CategoryAmounts } from "@/lib/categories";
import { eur } from "@/lib/format";
import { useT } from "../layout/LangProvider";
import { InfoTip, NumberInput, numberToInput, parseNumber } from "../ui";
import { toCents } from "@/lib/money";

/** One category row as typed in the form (amount kept as text until parsed). */
export interface CategoryForm {
  name: string;
  amount: string;
}

export const categoriesToForm = (c: Partial<Record<string, number>> | undefined, labels: Record<string, string>): CategoryForm[] =>
  Object.entries(c ?? {})
    .filter(([, v]) => v)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .map(([k, v]) => ({ name: categoryLabel(labels, k), amount: numberToInput(v ?? 0) }));

/** Parsed categories (merged by name), {} when empty, or null when an amount is invalid. */
export function parseCategories(rows: CategoryForm[]): CategoryAmounts | null {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const n = parseNumber(r.amount);
    if (n === null) return null;
    const k = r.name.trim() || "?";
    out[k] = (out[k] ?? 0) + n;
  }
  return cleanCategories(out) ?? {};
}

/**
 * "By category" editor under the expenses field: the month's expenses HT split by category.
 * Filled by the bank import, editable by hand; what it does not cover shows as uncategorized.
 */
export function CategoriesField({
  rows,
  onChange,
  expensesHt,
  suggestions,
}: {
  rows: CategoryForm[];
  onChange: (rows: CategoryForm[]) => void;
  expensesHt: number;
  suggestions: string[];
}) {
  const t = useT();
  const update = (i: number, patch: Partial<CategoryForm>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = () => onChange([...rows, { name: "", amount: rows.length ? "" : numberToInput(expensesHt) }]);
  const covered = rows.reduce((s, r) => s + toCents(parseNumber(r.amount) ?? 0), 0);
  const rest = toCents(expensesHt) - covered;

  if (!rows.length) {
    return (
      <div className="mt-1.5 flex items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={add}
          className="font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400"
        >
          + {t.catField}
        </button>
        <InfoTip>{t.catFieldInfo}</InfoTip>
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400">
        {t.catField} (HT)
        <InfoTip>{t.catFieldInfo}</InfoTip>
      </div>
      <datalist id="ventil-month-categories">
        {suggestions.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <input
            type="text"
            list="ventil-month-categories"
            aria-label={t.catLabel}
            placeholder={t.catLabel}
            maxLength={CATEGORY_MAX_LENGTH}
            value={r.name}
            title={r.name}
            onChange={(e) => update(i, { name: e.target.value })}
            className="min-w-0 flex-1 rounded-xl border border-zinc-300 bg-white px-2.5 py-2.5 text-xs outline-none focus:border-emerald-500 dark:border-zinc-700 dark:bg-zinc-950"
          />
          <div className="w-28 shrink-0">
            <NumberInput
              id={`cat-${i}`}
              value={r.amount}
              onChange={(v) => update(i, { amount: v })}
              suffix="€"
              invalid={parseNumber(r.amount) === null}
            />
          </div>
          <button
            type="button"
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
            aria-label={t.catRemove}
            title={t.catRemove}
            className="rounded-lg px-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            ✕
          </button>
        </div>
      ))}
      <p className={rest < 0 ? "text-xs font-medium text-amber-700 dark:text-amber-400" : "text-xs text-zinc-500"}>
        {rest < 0 ? t.catOver(eur(-rest / 100)) : rest > 0 ? t.catRest(eur(rest / 100)) : t.catAllCovered}
      </p>
      <button
        type="button"
        onClick={add}
        className="text-xs font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400"
      >
        + {t.catAdd}
      </button>
    </div>
  );
}
