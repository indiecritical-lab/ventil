"use client";

import type { ApplyValues, ImportTotals } from "@/lib/bank/transactions";
import { categoryLabel } from "@/lib/categories";
import { eur, pct } from "@/lib/format";
import { round2 } from "@/lib/money";
import { useT } from "../layout/LangProvider";

/** Which parts of the month an import fills. Pay is off by default: a salary line is not always the net pay. */
export const DEFAULT_FILL = {
  revenue: true,
  expenses: true,
  categories: true,
  urssaf: true,
  taxes: true,
  remuneration: false,
  cca: true,
  other: true,
  moves: true,
};
export type Fill = typeof DEFAULT_FILL;

/** The import's totals, each with a box to fill that part of the month, and the apply button. */
export function ImportFill({
  sum,
  fill,
  onFill,
  revApply,
  expApply,
  tvaRate,
  onApply,
  onClose,
}: {
  sum: ImportTotals;
  fill: Fill;
  onFill: (patch: Partial<Fill>) => void;
  revApply: ApplyValues;
  expApply: ApplyValues;
  tvaRate: number;
  onApply: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const revComputedVat = revApply.basis === "HT" ? round2(revApply.amount * tvaRate) : sum.revenue.vat;
  return (
    <div className="space-y-3 border-t border-zinc-200 p-5 text-sm dark:border-zinc-800">
      <Check checked={fill.revenue} onChange={(v) => onFill({ revenue: v })}>
        <span className="font-medium">{t.fillRevenue}</span>
        <span className="block text-xs text-zinc-500">
          {t.totalsLine(eur(sum.revenue.ttc), eur(sum.revenue.ht), eur(sum.revenue.vat), sum.revenue.count)}
        </span>
        {revApply.basis === "HT" && Math.abs(revComputedVat - sum.revenue.vat) >= 1 && (
          <span className="block text-xs text-amber-700 dark:text-amber-400">
            {t.revenueRateNote(eur(sum.revenue.vat), eur(revComputedVat))}
          </span>
        )}
      </Check>
      <Check checked={fill.expenses} onChange={(v) => onFill({ expenses: v })}>
        <span className="font-medium">{t.fillExpenses}</span>
        <span className="block text-xs text-zinc-500">
          {t.totalsLine(eur(sum.expenses.ttc), eur(sum.expenses.ht), eur(sum.expenses.vat), sum.expenses.count)}
        </span>
        {expApply.tvaRate !== undefined && <span className="block text-xs text-zinc-500">{t.mixedRateNote(pct(expApply.tvaRate))}</span>}
        {sum.assets.length > 0 && (
          <span className="block text-xs text-zinc-500">
            {t.fillAssets(sum.assets.length, eur(sum.assets.reduce((x, a) => x + a.amountHt, 0)))}
          </span>
        )}
      </Check>
      {sum.expenses.count > 0 && (
        <Check checked={fill.categories} onChange={(v) => onFill({ categories: v })}>
          <span className="font-medium">{t.fillCategories}</span>
          <span className="block text-xs text-zinc-500">
            {Object.entries(sum.categories)
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => `${categoryLabel(t.cat, k)} ${eur(v)}`)
              .join(" · ")}
          </span>
        </Check>
      )}
      {sum.tvaCount + sum.isCfeCount > 0 && (
        <Check checked={fill.taxes} onChange={(v) => onFill({ taxes: v })}>
          {t.fillTaxes(eur(sum.tvaPaid), eur(sum.isCfePaid), sum.tvaCount + sum.isCfeCount)}
        </Check>
      )}
      {sum.urssafCount > 0 && (
        <Check checked={fill.urssaf} onChange={(v) => onFill({ urssaf: v })}>
          {t.fillUrssaf(eur(sum.urssafPaid), sum.urssafCount)}
        </Check>
      )}
      {sum.salaryCount > 0 && (
        <Check checked={fill.remuneration} onChange={(v) => onFill({ remuneration: v })}>
          {t.fillRemuneration(eur(sum.salaryPaid), sum.salaryCount)}
        </Check>
      )}
      {sum.ccaCount > 0 && (
        <Check checked={fill.cca} onChange={(v) => onFill({ cca: v })}>
          {t.fillCca(eur(sum.ccaIn), eur(sum.ccaOut), sum.ccaCount)}
        </Check>
      )}
      {sum.otherCount > 0 && (
        <Check checked={fill.other} onChange={(v) => onFill({ other: v })}>
          {t.fillOther(eur(sum.otherIn + sum.loanIn + sum.capitalIn + sum.dividendsIn), eur(sum.otherOut), sum.otherCount)}
        </Check>
      )}
      {sum.mainToPockets !== null && (
        <Check checked={fill.moves !== false} onChange={(v) => onFill({ moves: v })}>
          {t.fillMoves(eur(sum.mainToPockets), sum.mainToPocketsCount)}
        </Check>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl px-4 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {t.cancel}
        </button>
        <button
          type="button"
          onClick={onApply}
          disabled={
            !fill.revenue &&
            !fill.expenses &&
            !fill.categories &&
            !fill.urssaf &&
            !fill.taxes &&
            !fill.remuneration &&
            !fill.cca &&
            !fill.other
          }
          className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {t.apply}
        </button>
      </div>
    </div>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" />
      <span>{children}</span>
    </label>
  );
}
