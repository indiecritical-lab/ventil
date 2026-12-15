"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  classify,
  defaultVatRate,
  htOf,
  toApply,
  totals,
  type ApplyValues,
  type BankTx,
  type Classification,
  type MonthLines,
  type RowChoice,
} from "@/lib/bank/transactions";
import { ACCOUNT_OPTIONS } from "@/lib/pcg";
import type { LegalForm } from "@/lib/legal-forms";
import { categoryLabel, looksLikeEquipment, suggestCategory } from "@/lib/categories";
import { CsvFormatError, parseQontoCsv, type CsvImport } from "@/lib/bank/qonto-csv";
import { ASSET_THRESHOLD_HT, DEFAULT_ASSET_YEARS, type FixedAsset } from "@/lib/pockets";
import { LOCALES, monthLabel } from "@/lib/i18n";
import { useLang, useT } from "../layout/LangProvider";
import { formatDate } from "@/lib/date-format";
import { Segmented } from "../ui";
import { DEFAULT_FILL, ImportFill, type Fill } from "./ImportFill";
import { TxList } from "./ImportTxList";
import { useManualReceipts } from "./useManualReceipts";

export interface ImportResult {
  revenue?: ApplyValues;
  expenses?: ApplyValues;
  urssafDebitPaid?: number;
  /** Tax payments of the month, out of the TVA and IS/CFE pockets. */
  taxes?: { tvaPaid: number; isCfePaid: number };
  netRemuneration?: number;
  cca?: { in: number; out: number };
  /** Other cash movements (capital, loan, placement). */
  other?: { in: number; out: number; loan: number; capital: number; dividends: number };
  /** What really left the main account for the pockets (and taxes it paid itself). */
  mainToPockets?: number;
  /** Of the taxes and URSSAF filled, what the main account paid itself (not a pocket). */
  paidFromMain?: { tva?: number; urssaf?: number; isCfe?: number };
  /** Equipment among the expenses; set whenever expenses are filled (empty = none). */
  assets?: FixedAsset[];
  /** Expenses HT per category; set whenever expenses are filled. */
  categories?: Record<string, number>;
  /** The lines and choices behind these figures, saved with the month for a later review. */
  lines: MonthLines;
}

type Source = "api" | "csv";

export function ImportPanel({
  year,
  month,
  tvaRate,
  legalForm,
  qontoEnabled,
  knownCategories = [],
  saved = null,
  onApply,
  onClose,
}: {
  year: number;
  month: number;
  tvaRate: number;
  /** Legal structure: picks the PCG accounts of pay and contributions (TNS or assimilé salarié). */
  legalForm: LegalForm;
  qontoEnabled: boolean;
  /** Category names already used in saved months, suggested in the category boxes. */
  knownCategories?: string[];
  /** Lines saved with the month: opened for review instead of a new import. */
  saved?: MonthLines | null;
  onApply: (r: ImportResult) => void;
  onClose: () => void;
}) {
  const t = useT();
  const { lang, dateFormat } = useLang();
  const [source, setSource] = useState<Source>(qontoEnabled ? "api" : "csv");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txs, setTxs] = useState<BankTx[] | null>(null);
  const [csvInfo, setCsvInfo] = useState<Omit<CsvImport, "transactions"> | null>(null);
  // A month still in progress: Qonto's transactions only go up to this day.
  const [until, setUntil] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, RowChoice>>({});
  const [fill, setFill] = useState<Fill>(DEFAULT_FILL);
  const [showFine, setShowFine] = useState(!!saved);
  // Where the lines on screen come from, and when they were imported.
  const [origin, setOrigin] = useState<{ source: Source; importedAt: string } | null>(
    saved ? { source: saved.source, importedAt: saved.importedAt } : null,
  );
  const [reviewing, setReviewing] = useState(!!saved);
  const receipts = useManualReceipts(year, month);

  // Saved lines: restore the transactions, the choices made and the fields filled.
  useEffect(() => {
    if (!saved) return;
    const base = suggestions(saved.txs);
    setChoices(Object.fromEntries(saved.txs.map((tx) => [tx.id, { ...base[tx.id], ...saved.choices[tx.id] }])));
    setTxs(saved.txs);
    setFill((f) => ({ ...f, ...saved.fill }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    dialog.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  const classes = useMemo(() => {
    const out: Record<string, Classification> = {};
    for (const tx of txs ?? []) out[tx.id] = classify(tx);
    return out;
  }, [txs]);

  /** Ventil's suggestion for each transaction (what a fresh import starts from). */
  function suggestions(list: BankTx[]): Record<string, RowChoice> {
    const next: Record<string, RowChoice> = {};
    for (const tx of list) {
      const assignment = classify(tx).suggestion;
      const category = categoryLabel(t.cat, suggestCategory(tx));
      // Equipment-looking purchases from ASSET_THRESHOLD_HT up are ticked as equipment to depreciate.
      const equipment =
        tx.side === "debit" &&
        assignment === "expense" &&
        htOf(tx, defaultVatRate(tx, tvaRate)) >= ASSET_THRESHOLD_HT &&
        looksLikeEquipment(tx, category);
      next[tx.id] = {
        assignment,
        vatRate: defaultVatRate(tx, tvaRate),
        category,
        ...(equipment ? { assetYears: DEFAULT_ASSET_YEARS } : {}),
      };
    }
    return next;
  }

  function load(list: BankTx[], from: Source) {
    setChoices(suggestions(list));
    setTxs(list);
    setShowFine(false);
    setOrigin({ source: from, importedAt: new Date().toISOString() });
    setReviewing(false);
  }

  /** Back to Ventil's suggestions for every line (keeps the transactions). */
  function restart() {
    if (txs) setChoices(suggestions(txs));
  }

  async function fetchApi() {
    setLoading(true);
    setError(null);
    setCsvInfo(null);
    setUntil(null);
    try {
      const res = await fetch(`/api/qonto/transactions?year=${year}&month=${month}`, { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          body.code === "auth" ? t.qontoAuth : body.code === "rate" ? t.qontoRate : `${t.qontoDown}${body.error ? ` (${body.error})` : ""}`,
        );
        return;
      }
      setUntil((body.until as string | null) ?? null);
      load(body.transactions as BankTx[], "api");
    } catch {
      setError(t.qontoDown);
    } finally {
      setLoading(false);
    }
  }

  async function readCsv(file: File) {
    setError(null);
    setTxs(null);
    try {
      const { transactions, ...info } = parseQontoCsv(await file.text(), year, month);
      setCsvInfo(info);
      load(transactions, "csv");
    } catch (err) {
      setCsvInfo(null);
      setError(err instanceof CsvFormatError && err.message === "empty" ? t.csvEmpty : t.csvBadColumns);
    }
  }

  const sum = useMemo(() => totals(txs ?? [], choices, classes), [txs, choices, classes]);
  const revApply = toApply(sum.revenue, tvaRate);
  const expApply = toApply(sum.expenses, tvaRate);

  const review = (txs ?? []).filter((tx) => classes[tx.id]?.flags.length);
  const fine = (txs ?? []).filter((tx) => !classes[tx.id]?.flags.length);

  function apply() {
    const r: ImportResult = {
      lines: {
        source: origin?.source ?? source,
        importedAt: origin?.importedAt ?? new Date().toISOString(),
        txs: txs ?? [],
        choices,
        fill,
      },
    };
    if (fill.revenue) r.revenue = revApply;
    if (fill.expenses) {
      r.expenses = expApply;
      r.assets = sum.assets;
    }
    if (fill.categories) r.categories = sum.categories;
    if (fill.urssaf && sum.urssafCount) r.urssafDebitPaid = sum.urssafPaid;
    if (fill.taxes && sum.tvaCount + sum.isCfeCount) r.taxes = { tvaPaid: sum.tvaPaid, isCfePaid: sum.isCfePaid };
    if (fill.remuneration && sum.salaryCount) r.netRemuneration = sum.salaryPaid;
    if (fill.cca && sum.ccaCount) r.cca = { in: sum.ccaIn, out: sum.ccaOut };
    if (fill.other && sum.otherCount)
      r.other = {
        in: sum.otherIn,
        out: sum.otherOut,
        loan: sum.loanIn,
        capital: sum.capitalIn,
        dividends: sum.dividendsIn,
      };
    if (fill.moves !== false && sum.mainToPockets !== null) r.mainToPockets = sum.mainToPockets;
    if (sum.paidFromMain && (r.taxes || r.urssafDebitPaid !== undefined))
      r.paidFromMain = {
        ...(r.taxes ? { tva: sum.paidFromMain.tva, isCfe: sum.paidFromMain.isCfe } : {}),
        ...(r.urssafDebitPaid !== undefined ? { urssaf: sum.paidFromMain.urssaf } : {}),
      };
    onApply(r);
  }

  // Category names to suggest: this import's, the saved months', then the built-in ones.
  const categoryOptions = Array.from(
    new Set(
      [
        ...Object.values(choices).map((c) => c.category ?? ""),
        ...knownCategories,
        ...Object.entries(t.cat)
          .filter(([k]) => k !== "uncategorized")
          .map(([, v]) => v),
      ]
        .map((c) => c.trim())
        .filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b));

  const setChoice = (id: string, patch: Partial<RowChoice>) => setChoices((c) => ({ ...c, [id]: { ...c[id], ...patch } }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        tabIndex={-1}
        className="flex max-h-[95dvh] w-full max-w-4xl flex-col overflow-y-auto rounded-t-2xl sm:overflow-hidden border border-zinc-200 bg-white shadow-xl outline-none sm:rounded-2xl dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="flex items-start justify-between gap-4 border-b border-zinc-200 p-5 dark:border-zinc-800">
          <div>
            <h2 id="import-title" className="text-lg font-semibold">
              {reviewing ? t.linesTitle(monthLabel(t, year, month)) : t.importTitle(monthLabel(t, year, month))}
            </h2>
            <p className="mt-1 text-sm text-zinc-500">{t.importIntro}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            ✕
          </button>
        </div>

        <div className="space-y-5 p-5 sm:min-h-0 sm:flex-1 sm:overflow-y-auto">
          <div className="flex flex-wrap items-center gap-3">
            {qontoEnabled && (
              <Segmented
                label={t.importBtn}
                options={[
                  { value: "api" as const, label: t.sourceApi },
                  { value: "csv" as const, label: t.sourceCsv },
                ]}
                value={source}
                onChange={(s) => {
                  setSource(s);
                  setError(null);
                }}
              />
            )}
            {source === "api" ? (
              <button
                type="button"
                onClick={fetchApi}
                disabled={loading}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {loading ? t.fetching : t.fetchApi}
              </button>
            ) : (
              <label className="cursor-pointer rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
                {t.chooseFile}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) readCsv(f);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
          {source === "csv" && !reviewing && <p className="text-xs leading-relaxed text-zinc-500">{t.csvHelp}</p>}
          {!qontoEnabled && !reviewing && (
            <p className="text-xs leading-relaxed text-zinc-500">
              {t.apiNoKeys}{" "}
              <a
                href="#settings"
                onClick={onClose}
                className="font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400"
              >
                {t.apiAddKeys}
              </a>
            </p>
          )}
          {txs && txs.length > 0 && origin && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
              <span>
                {(reviewing ? t.linesSaved : t.linesNew)(
                  txs.length,
                  new Date(origin.importedAt).toLocaleDateString(LOCALES[lang], { day: "numeric", month: "short", year: "numeric" }),
                  origin.source === "api" ? "Qonto API" : "CSV",
                )}{" "}
                {reviewing && t.linesReimport}
              </span>
              <button
                type="button"
                onClick={restart}
                title={t.linesRestartHelp}
                className="rounded-lg border border-emerald-600/40 px-2 py-1 font-medium hover:bg-emerald-100 dark:hover:bg-emerald-900"
              >
                ↺ {t.linesRestart}
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
              {error}
            </p>
          )}
          {until && (
            <p
              role="status"
              className="flex items-start gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400"
            >
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
              {t.qontoPartial(formatDate(until, dateFormat))}
            </p>
          )}
          {csvInfo && (
            <div className="space-y-1 text-xs text-zinc-500">
              {csvInfo.outsideMonth > 0 && <p>{t.csvOutside(csvInfo.outsideMonth)}</p>}
              {csvInfo.skipped > 0 && <p>{t.csvSkipped(csvInfo.skipped)}</p>}
              <details>
                <summary className="cursor-pointer">{t.csvColumns}</summary>
                <ul className="mt-1 list-inside list-disc">
                  {Object.entries(csvInfo.columns).map(([k, v]) => (
                    <li key={k}>
                      {k} ← « {v} »
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}

          {txs && txs.length === 0 && <p className="text-sm text-zinc-500">{t.noTx}</p>}

          {review.length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-amber-700 dark:text-amber-400">{t.toReview(review.length)}</h3>
              <TxList txs={review} classes={classes} choices={choices} setChoice={setChoice} legalForm={legalForm} receipts={receipts} />
            </section>
          )}
          {fine.length > 0 && (
            <section>
              <button
                type="button"
                onClick={() => setShowFine((v) => !v)}
                className="mb-2 text-sm font-semibold text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                {showFine ? "▾" : "▸"} {t.looksFine(fine.length)}
              </button>
              {showFine && (
                <TxList txs={fine} classes={classes} choices={choices} setChoice={setChoice} legalForm={legalForm} receipts={receipts} />
              )}
            </section>
          )}
        </div>

        <datalist id="ventil-accounts">
          {ACCOUNT_OPTIONS.map((a) => (
            <option key={a.value} value={a.value}>{`${a.value} · ${a.label}`}</option>
          ))}
        </datalist>
        <datalist id="ventil-categories">
          {categoryOptions.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {txs && txs.length > 0 && (
          <ImportFill
            sum={sum}
            fill={fill}
            onFill={(patch) => setFill((f) => ({ ...f, ...patch }))}
            revApply={revApply}
            expApply={expApply}
            tvaRate={tvaRate}
            onApply={apply}
            onClose={onClose}
          />
        )}
      </div>
    </div>
  );
}
