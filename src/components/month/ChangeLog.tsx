"use client";

import { useEffect, useState } from "react";
import type { Entry } from "@/lib/server/db";
import { fieldKind, movedResults, type ChangeRecord, type LogField, type LogResults, type LogValue } from "@/lib/changelog";
import type { FixedAsset } from "@/lib/pockets";
import { eur, pct } from "@/lib/format";
import { LOCALES, monthLabel, type Dict } from "@/lib/i18n";
import { useLang, useT } from "../layout/LangProvider";
import { Card, Segmented, cx } from "../ui";

const PAGE = 5;

function formatValue(t: Dict, field: LogField, v: LogValue): string {
  if (v === null || v === "") return t.clEmptyValue;
  switch (fieldKind(field)) {
    case "amount":
      return eur(v as number);
    case "rate":
      return pct(v as number);
    case "bool":
      return v ? t.clYes : t.clNo;
    case "assets": {
      const list = v as FixedAsset[];
      return t.clAssets(list.length, eur(list.reduce((s, a) => s + a.amountHt, 0)));
    }
    case "categories": {
      const values = Object.values(v as Record<string, number>);
      return t.clCategories(values.length, eur(values.reduce((s, x) => s + x, 0)));
    }
    case "text":
      return `“${v as string}”`;
    default:
      return String(v);
  }
}

const RESULT_LABEL = (t: Dict): Record<keyof LogResults, string> => ({
  tva: "TVA",
  urssaf: "URSSAF",
  isCfe: "IS & CFE",
  spendable: t.clSpendable,
});

/** Saves and deletes of months, newest first: which fields changed, when, and how the transfers moved. */
export function ChangeLog({ entries, selected }: { entries: Entry[]; selected: { year: number; month: number } }) {
  const t = useT();
  const { lang } = useLang();
  const [scope, setScope] = useState<"month" | "all">("month");
  const [records, setRecords] = useState<ChangeRecord[] | null>(null);
  const [error, setError] = useState(false);
  const [shown, setShown] = useState(PAGE);

  // Reload after every save or delete (the entries list changes) and when the month or scope changes.
  useEffect(() => {
    const q = scope === "month" ? `?year=${selected.year}&month=${selected.month}` : "?limit=300";
    let live = true;
    fetch(`/api/changes${q}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: ChangeRecord[]) => {
        if (!live) return;
        setRecords(data);
        setError(false);
      })
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [entries, scope, selected.year, selected.month]);

  useEffect(() => setShown(PAGE), [scope, selected.year, selected.month]);

  const dateFmt = new Intl.DateTimeFormat(LOCALES[lang], { dateStyle: "medium", timeStyle: "short" });
  const list = records ?? [];
  const labels = RESULT_LABEL(t);
  const colon = lang === "fr" ? "\u00a0:" : ":";

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="font-semibold">{t.clTitle}</h2>
          <p className="text-sm text-zinc-500">{t.clSubtitle}</p>
        </div>
        <Segmented
          label={t.clTitle}
          options={[
            { value: "month" as const, label: monthLabel(t, selected.year, selected.month) },
            { value: "all" as const, label: t.clAll },
          ]}
          value={scope}
          onChange={setScope}
        />
      </div>
      {error && <p className="border-t border-zinc-200 px-5 py-4 text-sm text-red-600 dark:border-zinc-800">{t.clLoadError}</p>}
      {!error && records && list.length === 0 && (
        <p className="border-t border-zinc-200 px-5 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800">
          {scope === "month" ? t.clEmptyMonth : t.clEmpty}
          <span className="mt-1 block text-xs text-zinc-400">{t.clSince}</span>
        </p>
      )}
      {list.length > 0 && (
        <ol className="divide-y divide-zinc-100 border-t border-zinc-200 dark:divide-zinc-800/60 dark:border-zinc-800">
          {list.slice(0, shown).map((r) => {
            const moved = movedResults(r.before, r.after);
            return (
              <li key={r.id} className="px-5 py-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="font-medium">
                    <span
                      className={cx(
                        "mr-2 inline-block h-2 w-2 rounded-full align-middle",
                        r.action === "create" ? "bg-emerald-500" : r.action === "delete" ? "bg-red-500" : "bg-sky-500",
                      )}
                      aria-hidden
                    />
                    {r.action === "create" ? t.clCreate : r.action === "delete" ? t.clDelete : t.clUpdate}
                    {scope === "all" && <span className="font-normal text-zinc-500"> · {monthLabel(t, r.year, r.month)}</span>}
                  </span>
                  <time dateTime={r.at} className="text-xs tabular-nums text-zinc-500">
                    {dateFmt.format(new Date(r.at))}
                  </time>
                </div>
                {r.changes.length === 0 ? (
                  r.action === "update" && <p className="mt-1 text-xs text-zinc-500">{t.clNoInputChange}</p>
                ) : (
                  <ul className="mt-1.5 space-y-0.5 text-xs">
                    {r.changes.map((c) => (
                      <li key={c.field} className="flex flex-wrap gap-x-1.5">
                        <span className="text-zinc-500">
                          {t.clFields[c.field] ?? c.field}
                          {colon}
                        </span>
                        {r.action === "update" ? (
                          <span className="tabular-nums">
                            <span className="text-zinc-400 line-through decoration-zinc-300 dark:decoration-zinc-600">
                              {formatValue(t, c.field, c.before)}
                            </span>
                            {" → "}
                            <span className="font-medium">{formatValue(t, c.field, c.after)}</span>
                          </span>
                        ) : (
                          <span className={cx("tabular-nums", r.action === "delete" && "text-zinc-400")}>
                            {formatValue(t, c.field, r.action === "delete" ? c.before : c.after)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {moved.length > 0 && (
                  <p className="mt-1.5 text-xs text-zinc-500">
                    {t.clPockets}
                    {colon}{" "}
                    {moved.map((k, i) => (
                      <span key={k} className="tabular-nums">
                        {i > 0 && " · "}
                        {labels[k]} {eur(r.before![k])} →{" "}
                        <span className="font-medium text-zinc-700 dark:text-zinc-300">{eur(r.after![k])}</span>
                      </span>
                    ))}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {list.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + 20)}
          className="w-full border-t border-zinc-200 px-5 py-2.5 text-sm font-medium text-emerald-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-emerald-400 dark:hover:bg-zinc-800/40"
        >
          {t.clMore(Math.min(20, list.length - shown))}
        </button>
      )}
    </Card>
  );
}
