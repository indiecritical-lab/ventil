"use client";

import { useEffect, useState } from "react";
import { useLang, useT } from "../layout/LangProvider";
import { Card, InfoTip } from "../ui";
import { LOCALES } from "@/lib/i18n";

interface BackupInfo {
  dir: string;
  keep: number;
  backups: { name: string; date: string; bytes: number; modified: string }[];
}

interface FecInfo {
  from: string;
  to: string;
  siren: boolean;
  savedMonths: number;
  entries: number;
  monthsWithoutLines: { year: number; month: number }[];
  fileName: string;
}

const btn =
  "inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";

/** Daily database backups and the yearly accountant export. */
export function DataCard({ years }: { years: number[] }) {
  const t = useT();
  const current = new Date().getFullYear();
  const [year, setYear] = useState(years.includes(current) ? current : (years[0] ?? current));
  const { lang } = useLang();
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [state, setState] = useState<"idle" | "running" | "done" | "error">("idle");
  const [fec, setFec] = useState<FecInfo | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/export/fec?year=${year}&info=1`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((x) => live && setFec(x))
      .catch(() => live && setFec(null));
    return () => {
      live = false;
    };
  }, [year]);

  useEffect(() => {
    fetch("/api/backup", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setInfo)
      .catch(() => setInfo(null));
  }, []);

  async function backup() {
    setState("running");
    try {
      const res = await fetch("/api/backup", { method: "POST" });
      if (!res.ok) throw new Error();
      setInfo(await res.json());
      setState("done");
    } catch {
      setState("error");
    }
  }

  const latest = info?.backups[0];
  const ym = (s: string) => `${s.slice(5, 7)}/${s.slice(0, 4)}`;
  const when = (iso: string) => new Date(iso).toLocaleString(LOCALES[lang], { dateStyle: "medium", timeStyle: "short" });

  return (
    <Card>
      <div className="px-5 py-4">
        <h2 className="font-semibold">{t.dataTitle}</h2>
        <p className="text-sm text-zinc-500">{t.dataSubtitle}</p>
      </div>
      <div className="grid gap-px border-t border-zinc-200 bg-zinc-200 dark:border-zinc-800 dark:bg-zinc-800 md:grid-cols-2">
        <div className="space-y-3 bg-white px-5 py-4 dark:bg-zinc-900">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            {t.backupTitle}
            <InfoTip>{t.backupInfo}</InfoTip>
          </h3>
          {info && (
            <div className="space-y-0.5 text-sm">
              {info.keep === 0 && <p className="text-amber-700 dark:text-amber-400">{t.backupOff}</p>}
              <p>{latest ? t.backupLast(when(latest.modified)) : t.backupNone}</p>
              {info.keep > 0 && <p className="text-xs text-zinc-500">{t.backupCount(info.backups.length, info.keep)}</p>}
              <p className="break-all text-xs text-zinc-500">
                {t.backupDir} : <code>{info.dir}</code>
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={backup} disabled={state === "running"} className={btn}>
              {state === "running" ? t.backupRunning : t.backupNow}
            </button>
            {latest && (
              <a href={`/api/backup?file=${encodeURIComponent(latest.name)}`} download className={btn}>
                {t.backupDownload}
              </a>
            )}
            {state === "done" && <span className="text-xs text-emerald-600 dark:text-emerald-400">{t.backupDone}</span>}
            {state === "error" && <span className="text-xs text-red-600">{t.backupError}</span>}
          </div>
        </div>
        <div className="space-y-3 bg-white px-5 py-4 dark:bg-zinc-900">
          <h3 className="text-sm font-semibold">{t.exportTitle}</h3>
          <p className="text-xs text-zinc-500">{t.exportInfo}</p>
          <div className="flex flex-wrap items-center gap-2">
            {years.length > 1 && (
              <select
                aria-label={t.year}
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            )}
            <a href={`/api/export/accountant?year=${year}`} className={btn}>
              {t.exportBtn(year)}
            </a>
            <a href={`/api/export/accountant?year=${year}&format=pdf`} className={btn}>
              {t.exportPdf(year)}
            </a>
            {fec?.siren && fec.entries > 0 ? (
              <a href={`/api/export/fec?year=${year}`} className={btn} title={fec.fileName}>
                {t.fecBtn(year)}
              </a>
            ) : (
              <button type="button" disabled className={btn} title={fec && !fec.siren ? t.fecNoSiren : t.fecEmpty}>
                {t.fecBtn(year)}
              </button>
            )}
          </div>
          <div className="space-y-1 border-t border-zinc-100 pt-3 text-xs text-zinc-500 dark:border-zinc-800">
            <p className="flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
              {t.fecTitle}
              <InfoTip>{t.fecInfo}</InfoTip>
            </p>
            {fec && (
              <>
                {fec.entries > 0 ? (
                  <p>
                    {t.fecCoverage(fec.entries, fec.savedMonths - fec.monthsWithoutLines.length, fec.savedMonths, ym(fec.from), ym(fec.to))}
                  </p>
                ) : (
                  <p>{t.fecEmpty}</p>
                )}
                {!fec.siren && <p className="text-amber-700 dark:text-amber-400">{t.fecNoSiren}</p>}
                {fec.entries > 0 && fec.monthsWithoutLines.length > 0 && (
                  <p className="text-amber-700 dark:text-amber-400">
                    {t.fecMissing(fec.monthsWithoutLines.map((m) => `${t.monthsShort[m.month - 1]} ${m.year}`).join(", "))}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
