"use client";

import { pct } from "@/lib/format";
import { useT } from "../layout/LangProvider";
import { Label, NumberInput, Segmented, linkButtonClass, textInputClass } from "../ui";
import { AssetsField } from "./AssetsField";
import { CategoriesField } from "./CategoriesField";
import type { MonthForm, ReadForm, ShownEstimate } from "./month-form";

const basisOptions = [
  { value: "TTC" as const, label: "TTC" },
  { value: "HT" as const, label: "HT" },
];

/** The month's input fields. `set(k)` returns the change handler of field `k`. */
export function MonthFields({
  form,
  parsed,
  set,
  estimate,
  tvaRate,
  expensesHt,
  assetsExceed,
  ccaOverdrawn,
  knownCategories,
  urssafPlan = false,
  taxName = "IS",
}: {
  form: MonthForm;
  parsed: ReadForm["parsed"];
  set: <K extends keyof MonthForm>(k: K) => (v: MonthForm[K]) => void;
  estimate: ShownEstimate | null;
  tvaRate: number;
  expensesHt: number;
  assetsExceed: boolean;
  ccaOverdrawn: boolean;
  knownCategories: string[];
  /** Link to the échéancier and debts on the planning page (TNS). */
  urssafPlan?: boolean;
  /** "IS" or "IR", for the skip option. */
  taxName?: string;
}) {
  const t = useT();
  const amount = (k: keyof ReadForm["parsed"], invalid = parsed[k] === null) => (
    <NumberInput id={k} value={form[k]} onChange={set(k)} suffix="€" invalid={invalid} />
  );
  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="revenue" info={t.revenueInfo}>
          {t.revenue}
        </Label>
        <div className="flex gap-2">
          {amount("revenue")}
          <Segmented label={t.revenueBasis} options={basisOptions} value={form.revenueBasis} onChange={set("revenueBasis")} />
        </div>
        {estimate && (
          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-zinc-500">
            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
            <span>
              {t.revenueEstimated(estimate.count, estimate.overdue)}{" "}
              <a href="/plan#invoices" className={linkButtonClass}>
                {t.seeInvoices}
              </a>
            </span>
          </p>
        )}
      </div>
      <div>
        <Label htmlFor="expenses" info={t.expensesInfo}>
          {t.expenses}
        </Label>
        <div className="flex gap-2">
          {amount("expenses")}
          <Segmented label={t.expensesBasis} options={basisOptions} value={form.expensesBasis} onChange={set("expensesBasis")} />
        </div>
        {form.expensesTvaRate !== null && (
          <p className="mt-1.5 text-xs text-zinc-500">
            {t.importedRate(pct(form.expensesTvaRate))}{" "}
            <button type="button" onClick={() => set("expensesTvaRate")(null)} className={linkButtonClass}>
              {t.resetRate}
            </button>
          </p>
        )}
        <AssetsField rows={form.assets} onChange={set("assets")} exceeds={assetsExceed} />
        <CategoriesField rows={form.categories} onChange={set("categories")} expensesHt={expensesHt} suggestions={knownCategories} />
      </div>
      <div>
        <Label htmlFor="netRemuneration" info={t.netRemunerationInfo}>
          {t.netRemuneration}
        </Label>
        {amount("netRemuneration")}
      </div>
      <div>
        <Label htmlFor="urssafDebitPaid" info={t.urssafDebitInfo} hint={t.optional}>
          {t.urssafDebit}
        </Label>
        {amount("urssafDebitPaid")}
        <label title={t.skipUrssafHelp} className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
          <input
            id="skipUrssaf"
            type="checkbox"
            checked={form.skipUrssaf}
            onChange={(e) => set("skipUrssaf")(e.target.checked)}
            className="h-4 w-4 accent-emerald-600"
          />
          {t.skipUrssaf}
        </label>
        {urssafPlan && (
          <a href="/plan#urssaf" className={`${linkButtonClass} mt-1.5 block`}>
            {t.urssafPlanLink}
          </a>
        )}
      </div>
      <div className="grid grid-cols-2 items-end gap-3">
        <div>
          <Label htmlFor="tvaPaid" info={t.tvaPaidInfo}>
            {t.tvaPaid}
          </Label>
          {amount("tvaPaid")}
        </div>
        <div>
          <Label htmlFor="isCfePaid" info={t.isCfePaidInfo}>
            {t.isCfePaid}
          </Label>
          {amount("isCfePaid")}
        </div>
        <label
          title={t.skipIsHelp(taxName)}
          className="col-span-2 -mt-1 flex cursor-pointer items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400"
        >
          <input
            id="skipIs"
            type="checkbox"
            checked={!!form.skipIs}
            onChange={(e) => set("skipIs")(e.target.checked)}
            className="h-4 w-4 accent-emerald-600"
          />
          {t.skipIs(taxName)}
        </label>
      </div>
      <div>
        <Label htmlFor="ccaIn" info={t.ccaInInfo} hint={t.optional}>
          {t.ccaIn}
        </Label>
        {amount("ccaIn")}
      </div>
      <div>
        <Label htmlFor="ccaOut" info={t.ccaOutInfo} hint={t.optional}>
          {t.ccaOut}
        </Label>
        {amount("ccaOut", parsed.ccaOut === null || ccaOverdrawn)}
      </div>
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
        <div>
          <Label htmlFor="dividendsIn" info={t.dividendsInInfo}>
            {t.dividendsIn}
          </Label>
          {amount("dividendsIn")}
        </div>
        <div>
          <Label htmlFor="loanIn" info={t.loanInInfo}>
            {t.loanIn}
          </Label>
          {amount("loanIn")}
        </div>
        <div>
          <Label htmlFor="capitalIn" info={t.capitalInInfo}>
            {t.capitalIn}
          </Label>
          {amount("capitalIn")}
        </div>
      </div>
      <div className="grid grid-cols-2 items-end gap-3">
        <div>
          <Label htmlFor="otherIn" info={t.otherInInfo}>
            {t.otherIn}
          </Label>
          {amount("otherIn")}
        </div>
        <div>
          <Label htmlFor="otherOut" info={t.otherOutInfo}>
            {t.otherOut}
          </Label>
          {amount("otherOut")}
        </div>
      </div>
      <div>
        <Label htmlFor="note" hint={t.optional}>
          {t.note}
        </Label>
        <input
          id="note"
          type="text"
          maxLength={500}
          value={form.note}
          onChange={(e) => set("note")(e.target.value)}
          className={textInputClass}
        />
      </div>
      <p className="text-xs text-zinc-500">{t.tvaHint(pct(tvaRate))}</p>
    </div>
  );
}
