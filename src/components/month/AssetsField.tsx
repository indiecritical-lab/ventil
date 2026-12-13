"use client";

import { ASSET_THRESHOLD_HT, ASSET_YEAR_OPTIONS, DEFAULT_ASSET_YEARS, type FixedAsset } from "@/lib/pockets";
import { eur } from "@/lib/format";
import { useT } from "../layout/LangProvider";
import { InfoTip, NumberInput, numberToInput, parseNumber } from "../ui";
import { round2 } from "@/lib/money";

/** One equipment row as typed in the form (amount kept as text until parsed). */
export interface AssetForm {
  label: string;
  amount: string;
  years: number;
}

export const assetToForm = (a: FixedAsset): AssetForm => ({ label: a.label, amount: numberToInput(a.amountHt), years: a.years });

/** Parsed assets, or null when an amount is invalid. Empty or zero rows are dropped. */
export function parseAssets(rows: AssetForm[]): FixedAsset[] | null {
  const out: FixedAsset[] = [];
  for (const r of rows) {
    const n = parseNumber(r.amount);
    if (n === null) return null;
    if (n > 0) out.push({ label: r.label.trim(), amountHt: round2(n), years: r.years });
  }
  return out;
}

/**
 * "Of which equipment" editor under the expenses field: items whose HT price is depreciated
 * for IS over a few years instead of being deducted in the month.
 */
export function AssetsField({ rows, onChange, exceeds }: { rows: AssetForm[]; onChange: (rows: AssetForm[]) => void; exceeds: boolean }) {
  const t = useT();
  const update = (i: number, patch: Partial<AssetForm>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = () => onChange([...rows, { label: "", amount: "", years: DEFAULT_ASSET_YEARS }]);

  if (!rows.length) {
    return (
      <div className="mt-1.5 flex items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={add}
          className="font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400"
        >
          + {t.assets}
        </button>
        <InfoTip>{t.assetsInfo}</InfoTip>
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400">
        {t.assets}
        <InfoTip>{t.assetsInfo}</InfoTip>
      </div>
      {rows.map((r, i) => {
        const n = parseNumber(r.amount);
        return (
          <div key={i} className="space-y-1.5 border-t border-zinc-100 pt-2 first-of-type:border-0 first-of-type:pt-0 dark:border-zinc-800">
            <div className="flex gap-2">
              <input
                type="text"
                aria-label={t.assetLabel}
                placeholder={t.assetLabelPlaceholder}
                maxLength={120}
                value={r.label}
                onChange={(e) => update(i, { label: e.target.value })}
                className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-500 dark:border-zinc-700 dark:bg-zinc-950"
              />
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
                aria-label={t.removeAsset}
                title={t.removeAsset}
                className="rounded-lg px-2 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                ✕
              </button>
            </div>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1" title={t.assetAmount}>
                <NumberInput
                  id={`asset-${i}`}
                  value={r.amount}
                  onChange={(v) => update(i, { amount: v })}
                  suffix="€ HT"
                  invalid={n === null || exceeds}
                />
              </div>
              <select
                aria-label={t.assetYears}
                value={r.years}
                onChange={(e) => update(i, { years: Number(e.target.value) })}
                className="rounded-xl border border-zinc-300 bg-white px-2 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              >
                {ASSET_YEAR_OPTIONS.map((y) => (
                  <option key={y} value={y}>
                    {t.yearsOption(y)}
                  </option>
                ))}
              </select>
            </div>
            {n !== null && n > 0 && (
              <p className="text-xs text-zinc-500">
                {t.assetMonthly(eur(n / (r.years * 12)))}
                {n <= ASSET_THRESHOLD_HT && <> · {t.assetsUnder(eur(ASSET_THRESHOLD_HT))}</>}
              </p>
            )}
          </div>
        );
      })}
      {exceeds && <p className="text-xs font-medium text-red-600">{t.assetsExceed}</p>}
      <button
        type="button"
        onClick={add}
        className="text-xs font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400"
      >
        + {t.addAsset}
      </button>
    </div>
  );
}
