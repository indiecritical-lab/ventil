"use client";

import { useEffect, useRef, useState } from "react";
import { LEGAL_FORMS, defaultTaxRegime, type LegalForm } from "@/lib/legal-forms";
import { useCompany } from "./CompanyProvider";
import { useT } from "./LangProvider";
import { cx } from "../ui";

const field =
  "w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-zinc-700 dark:bg-zinc-950";

/** Current company (logo, name, structure) with a menu to switch to another one or add one. */
export function CompanySwitcher() {
  const t = useT();
  const { companies, current, logo } = useCompany();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [form, setForm] = useState<LegalForm>("SAS");
  const [tax, setTax] = useState<"IS" | "IR">("IS");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const me = companies.find((c) => c.id === current);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function go(id: number) {
    if (id === current) return setOpen(false);
    setBusy(true);
    const res = await fetch("/api/companies", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      return setError(t.coError);
    }
    window.location.reload();
  }

  async function create() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/companies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, legalForm: form, taxRegime: tax }),
    }).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      return setError(t.coError);
    }
    // Open the new company on the month page, with its settings open.
    window.location.assign("/?new=1#settings");
  }

  if (!me) return null;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t.coSwitch}
        className="flex max-w-[16rem] items-center gap-2 rounded-lg px-1.5 py-0.5 text-left text-sm text-zinc-600 transition hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
      >
        {logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/company/logo?c=${current}`} alt="" className="h-5 w-5 shrink-0 rounded bg-white object-contain" />
        )}
        <span className="truncate font-medium">{me.name || t.coUnnamed}</span>
        <span className="shrink-0 rounded bg-zinc-100 px-1.5 text-[11px] font-semibold text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
          {me.legalForm}
        </span>
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden>
          <path
            fillRule="evenodd"
            d="M5.2 7.2a1 1 0 0 1 1.4 0L10 10.6l3.4-3.4a1 1 0 1 1 1.4 1.4l-4.1 4.1a1 1 0 0 1-1.4 0L5.2 8.6a1 1 0 0 1 0-1.4Z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute left-0 z-30 mt-1 w-72 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
        >
          {companies.map((c) => (
            <button
              key={c.id}
              type="button"
              role="menuitemradio"
              aria-checked={c.id === current}
              disabled={busy}
              onClick={() => go(c.id)}
              className={cx(
                "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800",
                c.id === current && "font-semibold text-emerald-700 dark:text-emerald-400",
              )}
            >
              <span className="truncate">{c.name || t.coUnnamed}</span>
              <span className="shrink-0 text-xs text-zinc-500">{c.legalForm}</span>
            </button>
          ))}
          <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />
          {!adding ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => setAdding(true)}
              className="w-full rounded-lg px-2.5 py-2 text-left text-sm font-medium text-emerald-700 hover:bg-zinc-100 dark:text-emerald-400 dark:hover:bg-zinc-800"
            >
              + {t.coNew}
            </button>
          ) : (
            <form
              className="space-y-2 p-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) create();
              }}
            >
              <p className="text-sm font-semibold">{t.coNewTitle}</p>
              <label className="block text-xs text-zinc-500">
                {t.coName}
                <input autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={cx(field, "mt-1")} />
              </label>
              <label className="block text-xs text-zinc-500">
                {t.coForm}
                <select
                  value={form}
                  onChange={(e) => {
                    setForm(e.target.value as LegalForm);
                    setTax(defaultTaxRegime(e.target.value as LegalForm));
                  }}
                  className={cx(field, "mt-1")}
                >
                  {LEGAL_FORMS.map((f) => (
                    <option key={f} value={f}>
                      {t.formLabel[f]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-zinc-500">
                {t.taxRegime}
                <select value={tax} onChange={(e) => setTax(e.target.value as "IS" | "IR")} className={cx(field, "mt-1")}>
                  <option value="IS">{t.taxIs}</option>
                  <option value="IR">{t.taxIr}</option>
                </select>
              </label>
              <p className="text-xs text-zinc-500">{t.coNewHelp}</p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={!name.trim() || busy}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {t.coCreate}
                </button>
                <button
                  type="button"
                  onClick={() => setAdding(false)}
                  className="px-2 text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                >
                  {t.coCancel}
                </button>
              </div>
            </form>
          )}
          {error && (
            <p role="status" className="px-2.5 py-1 text-xs text-red-600">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
