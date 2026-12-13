"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { HealthCheck, HealthReport, HealthStatus } from "@/lib/server/health";
import type { Settings } from "@/lib/pockets";
import { useT } from "../layout/LangProvider";
import { Card, cx } from "../ui";

/** Where each item can be changed: a card of this page, or the month page. */
const FIX_LINK: Record<string, string> = {
  tvaDueDay: "#calendar",
  capitalSocial: "#pay",
  ccaOpening: "#settings",
  pocketOpening: "#pocket-check",
  pockets: "#pocket-check",
  unsaved: "/",
  profit: "/",
};

const ORDER: Record<HealthStatus, number> = { error: 0, warn: 1, info: 2, ok: 3 };

function StatusIcon({ status }: { status: HealthStatus }) {
  const cls = {
    ok: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400",
    warn: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400",
    error: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400",
    info: "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  }[status];
  const glyph = { ok: "✓", warn: "!", error: "×", info: "i" }[status];
  return (
    <span className={cx("grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold", cls)} aria-label={status}>
      {glyph}
    </span>
  );
}

/** Top of the planning page: is the setup healthy (backups, Qonto, pockets, settings, saved months)? */
export function HealthCard({
  settings,
  onSettings,
}: {
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void | Promise<void>;
}) {
  const t = useT();
  const [report, setReport] = useState<HealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [showOk, setShowOk] = useState(false);

  const run = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setReport((await res.json()) as HealthReport);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  // Run on open, and again when a setting this check reads changes on this page.
  const watched = JSON.stringify([
    settings.tvaDueDay,
    settings.capitalSocial,
    settings.ccaOpening,
    settings.pocketOpening,
    settings.pocketAccounts,
    settings.healthConfirmed,
  ]);
  useEffect(() => {
    const id = setTimeout(run, 800);
    return () => clearTimeout(id);
  }, [run, watched]);

  async function confirm(id: string) {
    await onSettings({ healthConfirmed: Array.from(new Set([...settings.healthConfirmed, id])) });
    run();
  }

  const checks = [...(report?.checks ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const errors = checks.filter((c) => c.status === "error").length;
  const warns = checks.filter((c) => c.status === "warn").length;
  const needsLook = (c: HealthCheck) => c.status === "error" || c.status === "warn";
  const visible = showOk || (!errors && !warns) ? checks : checks.filter(needsLook);
  const okCount = checks.length - errors - warns;
  const overall: HealthStatus = errors ? "error" : warns ? "warn" : "ok";

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          {report && <StatusIcon status={overall} />}
          <div className="min-w-0">
            <h2 className="font-semibold">{t.hcTitle}</h2>
            <p className="text-sm text-zinc-500">
              {error ? t.hcLoadError : !report ? t.hcChecking : errors || warns ? t.hcIssues(warns, errors) : t.hcAllOk(checks.length)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={loading}
          className="rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          {loading ? t.hcChecking : t.hcRefresh}
        </button>
      </div>

      {report && (errors > 0 || warns > 0 || showOk) && (
        <ul className="divide-y divide-zinc-100 border-t border-zinc-200 dark:divide-zinc-800/60 dark:border-zinc-800">
          {visible.map((c) => {
            const text = t.hcText[`${c.id}.${c.state}`]?.(c.values ?? {}) ?? c.state;
            const fix = FIX_LINK[c.id];
            return (
              <li key={c.id} className="flex items-start gap-3 px-5 py-3 text-sm">
                <StatusIcon status={c.status} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{t.hcNames[c.id] ?? c.id}</p>
                  <p className="break-words text-xs leading-relaxed text-zinc-500">{text}</p>
                  {needsLook(c) && (c.confirmable || fix) && (
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {fix &&
                        (fix.startsWith("#") ? (
                          <a
                            href={fix}
                            className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                          >
                            {t.hcFix}
                          </a>
                        ) : (
                          <Link
                            href={fix}
                            className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                          >
                            {t.hcFix}
                          </Link>
                        ))}
                      {c.confirmable && (
                        <button
                          type="button"
                          onClick={() => confirm(c.id)}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          {t.hcConfirm}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {report && (errors > 0 || warns > 0 ? okCount > 0 : true) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 px-5 py-2.5 text-xs dark:border-zinc-800">
          <button type="button" onClick={() => setShowOk(!showOk)} className="font-medium text-emerald-700 dark:text-emerald-400">
            {showOk ? t.hcHideOk : t.hcShowOk(errors || warns ? okCount : checks.length)}
          </button>
          <span className="text-zinc-400">{t.hcCheckedAt(report.at)}</span>
        </div>
      )}
    </Card>
  );
}
