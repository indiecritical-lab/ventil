"use client";

import { useEffect, useState } from "react";
import type { Invoice } from "@/lib/server/invoices";
import { useStorageKey } from "../layout/CompanyProvider";
import type { Settings } from "@/lib/pockets";
import type { Entry } from "@/lib/server/db";
import { projectAnyYear, projectFirstExercise } from "@/lib/planning/projection";
import { rulesOf } from "@/lib/legal-forms";
import { eur } from "@/lib/format";
import { useT } from "../layout/LangProvider";
import { Card, InfoTip, NumberInput, cx, parseNumber } from "../ui";
import { readStored, writeStored } from "@/lib/browser-store";

/** Year-end projection of profit, IS and the URSSAF regularisation from the saved months. */
export function ProjectionCard({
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
  const monthLabel = (m: { year: number; month: number }) => `${t.monthsShort[m.month - 1]} ${m.year}`;
  const saved = Array.from(new Set(entries.map((e) => e.year)));
  const current = new Date().getFullYear();
  const lastYear = saved.length ? Math.max(...saved) : current;
  // Saved years, plus the years after the last saved one up to two years ahead (estimated).
  const years = [...saved];
  for (let y = lastYear + 1; y <= Math.max(current, lastYear) + 2; y++) years.push(y);
  years.sort((a, b) => b - a);
  // Planned net pay for the estimated months (this browser only); empty = the saved months' average.
  const payKey = useStorageKey("ventil.projectionPay");
  const [payText, setPayText] = useState("");
  useEffect(() => {
    setPayText(readStored(payKey) ?? "");
  }, [payKey]);
  function changePay(v: string) {
    setPayText(v);
    writeStored(payKey, v);
  }
  const payParsed = payText.trim() === "" ? null : parseNumber(payText);
  const opts = { invoices, today, payPerMonth: payParsed };
  const exercise = projectFirstExercise(entries, settings, opts);
  const [choice, setChoice] = useState<number | "exercise">(saved.includes(current) ? current : lastYear);
  const p = choice === "exercise" ? exercise : projectAnyYear(entries, settings, choice, opts);
  const year = p?.year ?? current;
  if (!p) return null;

  const reg = p.urssafRegularisation;
  const tiles: [string, number, string, string][] = [
    [t.projProfit, p.projected.profit, "", p.kind === "exercise" ? t.projProfitHelpExercise : t.projProfitHelp],
    [
      settings.taxRegime === "IR" ? t.projIs.replace(/\bIS\b/, "IR") : t.projIs,
      p.isProjected,
      "text-amber-600 dark:text-amber-400",
      t.projIsHelp(eur(p.actual.isProvisioned), eur(p.isToProvision)),
    ],
    rulesOf(settings.legalForm).regularisation
      ? [
          reg >= 0 ? t.projRegOwed : t.projRegRefund,
          Math.abs(reg),
          reg >= 0 ? "text-urssaf" : "text-emerald-600 dark:text-emerald-400",
          p.assumedDebits ? t.projRegAssumed : p.kind === "exercise" ? t.projRegHelpExercise : t.projRegHelp(year + 1),
        ]
      : [t.projUrssaf, p.projected.urssaf, "text-urssaf", t.projNoReg],
    [t.projNet, p.netResult, "text-emerald-700 dark:text-emerald-400", t.projNetHelp],
  ];
  const rows: [string, number, number][] = [
    [t.projRevenue, p.actual.revenueHt, p.projected.revenueHt],
    [t.projExpenses, p.actual.expensesHt, p.projected.expensesHt],
    [t.projPay, p.actual.netPay, p.projected.netPay],
    [t.projProfitRow, p.actual.profit, p.projected.profit],
    [settings.taxRegime === "IR" ? t.projIsRow.replace(/\bIS\b/, "IR") : t.projIsRow, p.actual.isProvisioned, p.isProjected],
    [t.projCfe, p.actual.cfeProvisioned, p.cfeAnnual],
    [t.projUrssaf, p.actual.urssaf, p.projected.urssaf],
    [t.projDebits, p.actual.urssafDebits, p.projected.urssafDebits],
  ];

  return (
    <Card>
      <div className="flex items-start justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-1.5 font-semibold">
            {p.kind === "exercise" ? t.projTitleExercise(p.fromYear, p.year) : t.projTitle(year)}
            <InfoTip>{p.kind === "exercise" ? `${t.projInfo} ${t.projInfoExercise}` : t.projInfo}</InfoTip>
            {p.estimatedMonths > 0 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                {t.projEstimateBadge}
              </span>
            )}
          </h2>
          <p className="text-sm text-zinc-500">
            {p.basisMonths.length
              ? t.projSubtitleFuture(
                  p.basisMonths.length,
                  monthLabel(p.basisMonths[p.basisMonths.length - 1]),
                  monthLabel(p.basisMonths[0]),
                )
              : t.projSubtitle(p.savedMonths, p.estimatedMonths)}
            {p.invoiceMonths > 0 && ` ${t.projInvoiceMonths(p.invoiceMonths)}`}
          </p>
        </div>
        <select
          aria-label={t.year}
          value={String(choice)}
          onChange={(e) => setChoice(e.target.value === "exercise" ? "exercise" : Number(e.target.value))}
          className="shrink-0 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y > lastYear ? `${y} (${t.projEstimateOption})` : y}
            </option>
          ))}
          {exercise && <option value="exercise">{t.projTitleExercise(exercise.fromYear, exercise.year)}</option>}
        </select>
      </div>
      {p.estimatedMonths > 0 && settings.taxRegime !== "IR" && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-zinc-200 px-5 py-3 text-sm dark:border-zinc-800">
          <label htmlFor="proj-pay" className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300">
            {t.projPayLabel}
            <InfoTip>{t.projPayInfo}</InfoTip>
          </label>
          <div className="w-40">
            <NumberInput
              id="proj-pay"
              value={payText}
              onChange={changePay}
              suffix="€"
              invalid={payParsed === null && payText.trim() !== ""}
            />
          </div>
          <span className="text-xs text-zinc-400">
            {p.payPlanned ? t.projPayPlanned(eur(p.averagePay)) : t.projPayAverage(eur(p.averagePay))}
          </span>
        </div>
      )}
      <div className="grid grid-cols-2 gap-px border-y border-zinc-200 bg-zinc-200 dark:border-zinc-800 dark:bg-zinc-800 lg:grid-cols-4">
        {tiles.map(([label, value, color, help]) => (
          <div key={label} className="bg-white px-5 py-3 dark:bg-zinc-900">
            <p className="text-xs text-zinc-500">{label}</p>
            <p className={cx("mt-0.5 text-lg font-semibold tabular-nums", color)}>{eur(value)}</p>
            <p className="mt-0.5 text-xs text-zinc-400">{help}</p>
          </div>
        ))}
      </div>
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-xs text-zinc-500">
            <tr className="border-b border-zinc-200 dark:border-zinc-800">
              <th className="px-5 py-2 text-left font-medium">
                <span className="sr-only">{t.projItem}</span>
              </th>
              {p.savedMonths > 0 && <th className="px-3 py-2 text-right font-medium">{t.projActual(p.savedMonths)}</th>}
              <th className="px-5 py-2 text-right font-medium">{p.kind === "exercise" ? t.projExerciseEnd : t.projYearEnd}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, a, b]) => (
              <tr key={label} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                <td className="px-5 py-2 text-zinc-600 dark:text-zinc-300">{label}</td>
                {p.savedMonths > 0 && <td className="px-3 py-2 text-right">{eur(a)}</td>}
                <td className="px-5 py-2 text-right font-medium">{eur(b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
