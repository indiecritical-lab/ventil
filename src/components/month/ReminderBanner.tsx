"use client";

import { useStorageKey } from "../layout/CompanyProvider";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Settings } from "@/lib/pockets";
import type { Entry } from "@/lib/server/db";
import { deadlines, unsavedMonths } from "@/lib/planning/deadlines";
import { eur } from "@/lib/format";
import { monthLabel } from "@/lib/i18n";
import { useDateFormat, useT } from "../layout/LangProvider";
import { formatDayMonth } from "@/lib/date-format";
import { todayIso } from "@/lib/months";
import { deadlineLabel } from "../plan/DeadlineCalendar";
import { readStored, writeStored } from "@/lib/browser-store";

const DISMISS = "ventil.reminderDismissed";

/**
 * Reminder at the top of the month page: finished months not saved yet (import and save them so
 * the IS threshold and running totals stay right), and payments due in the next 7 days.
 * Dismissed until tomorrow (this browser).
 */
export function ReminderBanner({
  entries,
  settings,
  onOpen,
}: {
  entries: Entry[];
  settings: Settings;
  onOpen: (year: number, month: number, importNow: boolean) => void;
}) {
  const t = useT();
  const dateFormat = useDateFormat();
  const dismissKey = useStorageKey(DISMISS);
  // Dates only on the client, so the server render and hydration agree.
  const [today, setToday] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    const d = todayIso();
    setToday(d);
    setDismissed(readStored(dismissKey) === d);
  }, [dismissKey]);
  if (!today || dismissed) return null;

  const missing = unsavedMonths(entries, today, settings.businessStart);
  const week = new Date(`${today}T12:00:00`);
  week.setDate(week.getDate() + 7);
  const weekIso = todayIso(week);
  const soon = deadlines(entries, settings, today).filter((d) => d.date <= weekIso && d.amount > 0);
  if (!missing.length && !soon.length) return null;
  const first = missing[0];

  return (
    <div
      role="status"
      className="flex items-start justify-between gap-3 rounded-2xl border border-amber-300/80 bg-amber-50/90 px-5 py-3 text-sm text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/[0.06] dark:text-amber-100"
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        {first && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium">
              {missing.length === 1
                ? t.remindOne(monthLabel(t, first.year, first.month))
                : t.remindMany(missing.length, missing.map((m) => monthLabel(t, m.year, m.month)).join(", "))}
            </span>
            <button
              type="button"
              onClick={() => onOpen(first.year, first.month, true)}
              className="font-semibold underline-offset-2 hover:underline"
            >
              {t.remindImport(monthLabel(t, first.year, first.month))}
            </button>
          </div>
        )}
        {soon.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {t.remindDue}{" "}
              {soon.map((d, i) => (
                <span key={i}>
                  {i > 0 && " · "}
                  {d.date === today ? t.remindToday : formatDayMonth(d.date, dateFormat)} {deadlineLabel(t, d)} {eur(d.amount)}
                </span>
              ))}
            </span>
            <Link href="/plan" className="font-semibold underline-offset-2 hover:underline">
              {t.remindCalendar}
            </Link>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => {
          setDismissed(true);
          writeStored(dismissKey, today);
        }}
        aria-label={t.remindDismiss}
        title={t.remindDismiss}
        className="shrink-0 rounded-lg px-1.5 text-lg leading-none text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/40"
      >
        ×
      </button>
    </div>
  );
}
