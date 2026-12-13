"use client";

import { useState } from "react";
import { useCompany } from "../layout/CompanyProvider";
import { useT } from "../layout/LangProvider";
import { cx, textInputClass } from "../ui";

/** Deletes the current company after its name is typed (a backup of the database is written first). */
export function DeleteCompany({ name }: { name: string }) {
  const t = useT();
  const { companies, current } = useCompany();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (companies.length <= 1) return <p className="text-xs text-zinc-400">{t.coDeleteLast}</p>;
  const shown = name || t.coUnnamed;

  async function del() {
    setError(null);
    const q = new URLSearchParams({ id: String(current), confirm: name });
    const res = await fetch(`/api/companies?${q}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? t.coError);
    window.location.assign("/");
  }

  return (
    <div className="sm:col-span-2">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-red-600 underline-offset-2 hover:underline">
          {t.coDelete}
        </button>
      ) : (
        <div className="space-y-2 rounded-xl border border-red-200 p-3 dark:border-red-900">
          <p className="text-xs text-zinc-600 dark:text-zinc-300">{t.coDeleteConfirm(shown)}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label={t.coDelete}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className={cx(textInputClass, "max-w-64")}
            />
            <button
              type="button"
              disabled={typed.trim() !== name.trim()}
              onClick={del}
              className="rounded-xl bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40"
            >
              {t.coDeleteBtn}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="px-2 text-sm text-zinc-500">
              {t.coCancel}
            </button>
          </div>
          {error && (
            <p role="status" className="text-xs text-red-600">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
