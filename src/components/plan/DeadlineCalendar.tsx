"use client";

import { effectiveSchedule, rulesOf } from "@/lib/legal-forms";
import { useState } from "react";
import type { Settings } from "@/lib/pockets";
import type { Entry } from "@/lib/server/db";
import { POCKETS, type Pocket } from "@/lib/planning/balances";
import { deadlines, type Deadline } from "@/lib/planning/deadlines";
import { lastUrssafDebit } from "@/lib/planning/projection";
import { eur } from "@/lib/format";
import { todayIso } from "@/lib/months";
import type { Dict } from "@/lib/i18n";
import { useT } from "../layout/LangProvider";
import { Card, InfoTip, Segmented, Toggle, cx } from "../ui";
import { pocketColor, pocketName } from "./PocketCheck";

const dot: Record<Pocket, string> = { tva: "bg-tva", urssaf: "bg-urssaf", isCfe: "bg-iscfe" };

export function deadlineLabel(t: Dict, d: Deadline): string {
  const month = (m: number) => t.months[m - 1].toLowerCase();
  switch (d.kind) {
    case "tva":
      return d.months.length === 1 ? t.dlTvaMonth(`${month(d.months[0])} ${d.year}`) : t.dlTvaQuarter(Math.ceil(d.months[0] / 3), d.year);
    case "tvaAcompte":
      return t.dlTvaAcompte(month(d.months[0]), d.year);
    case "tvaAnnual":
      return t.dlTvaAnnual(d.year);
    case "tvaOverdue":
      return t.dlTvaOverdue(d.months.length);
    case "urssafDebit":
      return t.dlUrssafDebit(month(d.months[0]));
    case "urssafDsn":
      return t.dlUrssafDsn(d.months.length === 1 ? `${month(d.months[0])} ${d.year}` : t.dlQuarterName(Math.ceil(d.months[0] / 3), d.year));
    case "urssafReg":
      return d.amount >= 0 ? t.dlUrssafReg(d.year) : t.dlUrssafRefund(d.year);
    case "urssafDebt":
      return t.dlUrssafDebt(d.label ?? "", `${month(d.months[0])} ${d.year}`);
    case "irSolde":
      return t.dlIrSolde(d.year);
    case "isAcompte":
      return t.dlIsAcompte(d.months[0], d.year);
    case "isSolde":
      if (d.months[0] && d.months[0] < d.year) return t.dlIsFirst(d.months[0], d.year);
      return d.amount >= 0 ? t.dlIsSolde(d.year) : t.dlIsRefund(d.year);
    case "cfe":
      return t.dlCfe(d.year);
    case "cfeAcompte":
      return t.dlCfeAcompte(d.year);
  }
}

/** On a phone the calendar first shows this many months, the rest behind a button. */
const PHONE_MONTHS = 3;

/** Upcoming TVA, URSSAF, IS and CFE deadlines with amounts and what each pocket should hold by then. */
export function DeadlineCalendar({
  entries,
  settings,
  onSettings,
}: {
  entries: Entry[];
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
}) {
  const t = useT();
  const [filter, setFilter] = useState<Pocket | "all">("all");
  const [showSettings, setShowSettings] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const today = todayIso();
  const list = deadlines(entries, settings, today);
  if (!entries.length) return null;
  const shown = list.filter((d) => filter === "all" || d.pocket === filter);
  const shortCount = list.filter((d) => d.short).length;
  const noDebit = rulesOf(settings.legalForm).regime === "tns" && lastUrssafDebit(entries) === 0 && !settings.urssafImposed.year;

  const groups: { key: string; label: string; items: Deadline[] }[] = [];
  for (const d of shown) {
    const key = d.date.slice(0, 7);
    let g = groups.at(-1);
    if (!g || g.key !== key) {
      const [y, m] = key.split("-").map(Number);
      g = { key, label: `${t.months[m - 1]} ${y}`, items: [] };
      groups.push(g);
    }
    g.items.push(d);
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="flex items-center gap-1.5 font-semibold">
            {t.dlTitle}
            <InfoTip>{t.dlInfo}</InfoTip>
          </h2>
          <p className="text-sm text-zinc-500">{shortCount ? t.dlShortSummary(shortCount) : t.dlSubtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label={t.dlFilter}
            options={[{ value: "all" as const, label: t.dlAll }, ...POCKETS.map((p) => ({ value: p, label: pocketName(t, p) }))]}
            value={filter}
            onChange={setFilter}
          />
          <button
            type="button"
            onClick={() => setShowSettings(!showSettings)}
            aria-expanded={showSettings}
            className="rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium transition hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            {t.dlSettings}
          </button>
        </div>
      </div>

      {showSettings && (
        <div className="grid gap-4 border-t border-zinc-200 px-5 py-4 text-sm dark:border-zinc-800 sm:grid-cols-2">
          <div className="space-y-2">
            <Toggle checked={settings.tvaSimplified} onChange={(v) => onSettings({ tvaSimplified: v })} label={t.dlTvaSimplified} />
            <p className="text-xs text-zinc-500">{t.dlTvaSimplifiedHelp}</p>
          </div>
          <div className="space-y-2">
            <p className="font-medium text-zinc-700 dark:text-zinc-300">{t.dlTvaFiling}</p>
            <Segmented
              label={t.dlTvaFiling}
              options={[
                { value: "quarterly" as const, label: t.dlQuarterly },
                { value: "monthly" as const, label: t.dlMonthly },
              ]}
              value={settings.tvaFiling}
              onChange={(v) => onSettings({ tvaFiling: v })}
            />
            <label className="flex items-center gap-2 text-xs text-zinc-500">
              {t.dlTvaDueDay}
              <select
                value={settings.tvaDueDay}
                onChange={(e) => onSettings({ tvaDueDay: Number(e.target.value) })}
                className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              >
                {Array.from({ length: 10 }, (_, i) => 15 + i).map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="space-y-2">
            <label className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">{t.dlFirstExerciseEnd}</span>
              <select
                value={settings.firstExerciseEnd}
                onChange={(e) => onSettings({ firstExerciseEnd: Number(e.target.value) })}
                className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              >
                <option value={0}>{t.dlFirstExerciseDone}</option>
                {Array.from({ length: 4 }, (_, i) => Number(today.slice(0, 4)) - 1 + i).map((y) => (
                  <option key={y} value={y}>
                    {t.dlFirstExerciseYear(y)}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-xs text-zinc-500">{t.dlFirstExerciseHelp}</p>
          </div>
          <div className="space-y-2">
            <p className="font-medium text-zinc-700 dark:text-zinc-300">{t.dlUrssafSchedule}</p>
            <Segmented
              label={t.dlUrssafSchedule}
              options={
                rulesOf(settings.legalForm).regime === "assimile"
                  ? [
                      { value: "dsn15" as const, label: t.dlDsn15 },
                      { value: "dsnQuarterly" as const, label: t.dlDsnQuarterly },
                    ]
                  : [
                      { value: "monthly5" as const, label: t.dlMonthly5 },
                      { value: "monthly20" as const, label: t.dlMonthly20 },
                      { value: "quarterly" as const, label: t.dlQuarterlyUrssaf },
                    ]
              }
              value={effectiveSchedule(settings.legalForm, settings.urssafSchedule)}
              onChange={(v) => onSettings({ urssafSchedule: v })}
            />
          </div>
        </div>
      )}

      {settings.taxRegime !== "IR" && settings.firstExerciseEnd >= Number(today.slice(0, 4)) && (
        <p className="border-t border-zinc-200 px-5 py-2 text-xs text-zinc-500 dark:border-zinc-800">
          {t.dlFirstExercise(settings.firstExerciseEnd)}
        </p>
      )}
      {noDebit && <p className="border-t border-zinc-200 px-5 py-2 text-xs text-zinc-500 dark:border-zinc-800">{t.dlNoDebit}</p>}

      <div className="border-t border-zinc-200 dark:border-zinc-800">
        {groups.length === 0 && <p className="px-5 py-8 text-center text-sm text-zinc-500">{t.dlEmpty}</p>}
        {groups.map((g, gi) => (
          <div key={g.key} className={cx(!showAll && gi >= PHONE_MONTHS && "hidden sm:block")}>
            <p className="bg-zinc-50 px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:bg-zinc-800/40">
              {g.label}
            </p>
            <ul>
              {g.items.map((d, i) => {
                const day = Number(d.date.slice(8, 10));
                return (
                  <li
                    key={`${d.date}-${d.kind}-${i}`}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-zinc-100 px-5 py-2.5 text-sm last:border-0 dark:border-zinc-800/60"
                  >
                    <span className="w-10 shrink-0 tabular-nums text-zinc-500 sm:w-14">{d.approxDate ? `≈ ${t.dlApproxMonth}` : day}</span>
                    <span className={cx("h-2 w-2 shrink-0 rounded-full", dot[d.pocket])} aria-hidden />
                    <span className="min-w-0 flex-1">
                      {deadlineLabel(t, d)}
                      {d.estimate && (
                        <span className="ml-2 rounded-full bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-500 dark:bg-zinc-800">
                          {t.dlEstimate}
                        </span>
                      )}
                      {d.approxDate && <span className="block text-xs text-zinc-400">{t.dlRegWhen}</span>}
                    </span>
                    <span
                      className={cx(
                        "ml-auto text-right font-semibold tabular-nums sm:w-28",
                        d.amount < 0 && "text-emerald-600 dark:text-emerald-400",
                      )}
                    >
                      {d.amount < 0 ? `+${eur(-d.amount)}` : eur(d.amount)}
                    </span>
                    <span
                      className={cx(
                        "w-full pl-14 text-xs sm:w-64 sm:pl-0 sm:text-right",
                        d.short ? "text-red-600 dark:text-red-400" : "text-zinc-400",
                      )}
                    >
                      {d.amount <= 0
                        ? ""
                        : d.short
                          ? t.dlShort(pocketName(t, d.pocket), eur(d.balanceBefore), eur(d.amount - d.balanceBefore))
                          : t.dlCovered(pocketName(t, d.pocket), eur(d.balanceBefore))}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      {groups.length > PHONE_MONTHS && (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          className="w-full border-t border-zinc-200 px-5 py-2.5 text-sm font-medium text-emerald-700 sm:hidden dark:border-zinc-800 dark:text-emerald-400"
        >
          {showAll ? t.dlShowLess : t.dlShowAll(groups.length)}
        </button>
      )}
      <p className="border-t border-zinc-200 px-5 py-3 text-xs leading-relaxed text-zinc-400 dark:border-zinc-800">
        <span className={cx("font-medium", pocketColor.tva)}>●</span> TVA · <span className={cx("font-medium", pocketColor.urssaf)}>●</span>{" "}
        URSSAF · <span className={cx("font-medium", pocketColor.isCfe)}>●</span> IS & CFE. {t.dlFootnote}
      </p>
    </Card>
  );
}
