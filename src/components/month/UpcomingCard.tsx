"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Settings } from "@/lib/pockets";
import type { Entry } from "@/lib/server/db";
import { deadlines } from "@/lib/planning/deadlines";
import { eur } from "@/lib/format";
import { useLang, useT } from "../layout/LangProvider";
import { todayIso } from "@/lib/months";
import { deadlineLabel } from "../plan/DeadlineCalendar";
import { Card, cx } from "../ui";
import { LOCALES } from "@/lib/i18n";

const dotOf = { tva: "bg-tva", urssaf: "bg-urssaf", isCfe: "bg-iscfe" } as const;

/** The next payments due (45 days), so the transfers are seen against what will leave the pockets. */
export function UpcomingCard({ entries, settings }: { entries: Entry[]; settings: Settings }) {
  const t = useT();
  const { lang } = useLang();
  // Dates only on the client, so the server render and hydration agree.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(todayIso()), []);
  if (!today) return null;
  const end = new Date(`${today}T12:00:00`);
  end.setDate(end.getDate() + 45);
  const list = deadlines(entries, settings, today)
    .filter((d) => d.date <= todayIso(end) && d.amount > 0)
    .slice(0, 4);
  const locale = LOCALES[lang];
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-sm font-medium">{t.upcoming}</h2>
        <Link href="/plan#calendar" className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
          {t.seeCalendar}
        </Link>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-zinc-500">{t.upcomingNone}</p>
      ) : (
        <ul className="space-y-3">
          {list.map((d) => {
            const date = new Date(`${d.date}T12:00:00`);
            return (
              <li key={`${d.kind}-${d.date}-${d.year}-${d.months.join()}`} className="flex items-center gap-3 text-sm">
                <span className="w-11 shrink-0 rounded-md border border-zinc-200 py-1 text-center leading-tight dark:border-zinc-800">
                  <span className="block font-medium">{date.getDate()}</span>
                  <span className="block text-[10px] uppercase text-zinc-500">
                    {new Intl.DateTimeFormat(locale, { month: "short" }).format(date).replace(".", "")}
                  </span>
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className={cx("h-2 w-2 shrink-0 rounded-[2px]", dotOf[d.pocket])} aria-hidden />
                  <span className="truncate">{deadlineLabel(t, d)}</span>
                </span>
                <span className={cx("shrink-0", d.short && "text-red-600 dark:text-red-400")}>
                  {d.estimate ? "≈ " : ""}
                  {eur(d.amount)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
