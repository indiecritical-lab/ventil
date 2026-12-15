"use client";

import { useRef } from "react";
import {
  cashDest,
  CASH_DEST_KINDS,
  htOf,
  type Assignment,
  type BankTx,
  type CashDest,
  type Classification,
  type RowChoice,
} from "@/lib/bank/transactions";
import { accountLabel, isAccount, suggestAccount } from "@/lib/pcg";
import type { LegalForm } from "@/lib/legal-forms";
import { CATEGORY_MAX_LENGTH } from "@/lib/categories";
import { ASSET_THRESHOLD_HT, ASSET_YEAR_OPTIONS, DEFAULT_ASSET_YEARS, TVA_RATES } from "@/lib/pockets";
import { eur, pct } from "@/lib/format";
import { useDateFormat, useT } from "../layout/LangProvider";
import { formatDayMonth } from "@/lib/date-format";
import { Segmented, cx } from "../ui";
import type { ManualReceipts } from "./useManualReceipts";

/** The imported lines, each with where it goes, its VAT rate, category, equipment and PCG account. */
export function TxList({
  txs,
  classes,
  choices,
  setChoice,
  legalForm,
  receipts,
}: {
  txs: BankTx[];
  classes: Record<string, Classification>;
  choices: Record<string, RowChoice>;
  setChoice: (id: string, patch: Partial<RowChoice>) => void;
  legalForm: LegalForm;
  /** Receipts attached by hand, with their add and remove calls. */
  receipts?: ManualReceipts;
}) {
  const t = useT();
  const dateFormat = useDateFormat();
  const options: { value: Assignment; label: string }[] = [
    { value: "revenue", label: t.asRevenue },
    { value: "expense", label: t.asExpense },
    { value: "exclude", label: t.asExclude },
  ];
  return (
    <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {txs.map((tx) => {
        const c = classes[tx.id];
        const choice = choices[tx.id];
        if (!c || !choice) return null;
        const signed = tx.side === "credit" ? tx.amount : -tx.amount;
        return (
          <li
            key={tx.id}
            className={cx("flex flex-wrap items-center gap-x-4 gap-y-2 p-3", choice.assignment === "exclude" && "opacity-60")}
          >
            <div className="min-w-0 flex-1 basis-56">
              <div className="flex items-baseline gap-2">
                <span className="shrink-0 text-xs tabular-nums text-zinc-500">{formatDayMonth(tx.date, dateFormat)}</span>
                <span className="truncate text-sm font-medium" title={tx.counterparty}>
                  {tx.counterparty}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                {tx.category && <span>{tx.category}</span>}
                {tx.account && <span>· {tx.account}</span>}
                {(tx.note || tx.reference) && (
                  <span className="truncate" title={tx.note ?? tx.reference ?? ""}>
                    · {tx.note ?? tx.reference}
                  </span>
                )}
                {c.flags.map((f) => (
                  <span
                    key={f}
                    title={t.flagHelp[f]}
                    className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                  >
                    {t.flag[f]}
                  </span>
                ))}
              </div>
            </div>
            <div className="w-28 text-right">
              <div className={cx("text-sm font-semibold tabular-nums", signed > 0 ? "text-emerald-600 dark:text-emerald-400" : "")}>
                {signed > 0 ? "+" : "−"}
                {eur(tx.amount)}
              </div>
              <div className="text-xs tabular-nums text-zinc-500">
                {tx.vatAmount !== null ? (
                  `${t.colVat} ${eur(tx.vatAmount)}`
                ) : choice.assignment !== "exclude" ? (
                  <select
                    aria-label={t.vatAssumed}
                    title={t.vatAssumed}
                    value={choice.vatRate}
                    onChange={(e) => setChoice(tx.id, { vatRate: Number(e.target.value) })}
                    className="rounded-md border border-zinc-300 bg-white px-1 py-0.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    {TVA_RATES.map((r) => (
                      <option key={r} value={r}>{`${t.colVat} ${pct(r)}`}</option>
                    ))}
                  </select>
                ) : null}
              </div>
            </div>
            <Segmented
              label={t.colUse}
              options={options}
              value={choice.assignment}
              onChange={(v) => setChoice(tx.id, { assignment: v, account: undefined })}
            />
            {choice.assignment === "exclude" && CASH_DEST_KINDS.includes(c.kind) && (
              <select
                aria-label={t.cashDestLabel}
                title={t.cashDestHelp}
                value={cashDest(tx, choice, c.kind)}
                onChange={(e) => setChoice(tx.id, { cash: e.target.value as CashDest })}
                className="w-56 rounded-md border border-zinc-300 bg-white px-1.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950"
              >
                <option value="cca">{tx.side === "credit" ? t.cashDest.ccaIn : t.cashDest.ccaOut}</option>
                {tx.side === "credit" && (
                  <>
                    <option value="dividend">{t.cashDest.dividend}</option>
                    <option value="loan">{t.cashDest.loan}</option>
                    <option value="capital">{t.cashDest.capital}</option>
                  </>
                )}
                <option value="other">{tx.side === "credit" ? t.cashDest.otherIn : t.cashDest.otherOut}</option>
                <option value="none">{t.cashDest.none}</option>
              </select>
            )}
            <AccountBox tx={tx} choice={choice} kind={c.kind} legalForm={legalForm} setChoice={setChoice} />
            {choice.assignment === "expense" && (
              <input
                type="text"
                list="ventil-categories"
                aria-label={t.catLabel}
                title={t.catLabel}
                placeholder={t.catLabel}
                maxLength={CATEGORY_MAX_LENGTH}
                value={choice.category ?? ""}
                onChange={(e) => setChoice(tx.id, { category: e.target.value })}
                className="w-44 rounded-md border border-zinc-300 bg-white px-1.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950"
              />
            )}
            {tx.side === "debit" && choice.assignment === "expense" && htOf(tx, choice.vatRate) >= ASSET_THRESHOLD_HT && (
              <div className="flex items-center gap-1.5 text-xs" title={t.importAssetTitle}>
                <label className="flex cursor-pointer items-center gap-1.5 text-zinc-600 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={!!choice.assetYears}
                    onChange={(e) => setChoice(tx.id, { assetYears: e.target.checked ? DEFAULT_ASSET_YEARS : undefined })}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  {t.importAsset}
                </label>
                {choice.assetYears && (
                  <select
                    aria-label={t.assetYears}
                    value={choice.assetYears}
                    onChange={(e) => setChoice(tx.id, { assetYears: Number(e.target.value) })}
                    className="rounded-md border border-zinc-300 bg-white px-1 py-0.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    {ASSET_YEAR_OPTIONS.map((y) => (
                      <option key={y} value={y}>
                        {t.yearsOption(y)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            {receipts && <LineReceipts tx={tx} receipts={receipts} />}
          </li>
        );
      })}
    </ul>
  );
}

/** A line's receipts: Qonto's (count only) and the ones attached by hand, with a button to add more. */
function LineReceipts({ tx, receipts }: { tx: BankTx; receipts: ManualReceipts }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const own = receipts.files[tx.id] ?? [];
  const qonto = tx.receipts?.length ?? 0;
  const busy = !!receipts.busy[tx.id];
  const problem = receipts.problems[tx.id];
  return (
    <div className="flex basis-full flex-wrap items-center gap-1.5 text-xs">
      <span className="text-zinc-500">{t.receiptsLabel}</span>
      {qonto > 0 && (
        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
          {t.receiptQonto(qonto)}
        </span>
      )}
      {own.map((f) => (
        <span
          key={f.id}
          className="inline-flex max-w-60 items-center gap-1 rounded-full bg-emerald-50 py-0.5 pl-2 pr-1 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
        >
          <a href={receipts.href(f.id)} className="truncate hover:underline" title={f.name}>
            {f.name}
          </a>
          <button
            type="button"
            onClick={() => receipts.remove(tx.id, f.id)}
            aria-label={t.receiptRemove(f.name)}
            title={t.receiptRemove(f.name)}
            className="grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-emerald-200 dark:hover:bg-emerald-900"
          >
            ×
          </button>
        </span>
      ))}
      <input
        ref={input}
        type="file"
        multiple
        accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
        className="hidden"
        onChange={(e) => {
          const list = e.target.files;
          if (list && list.length) void receipts.add(tx.id, Array.from(list));
          e.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        title={t.receiptAddHelp}
        className="rounded-md border border-dashed border-zinc-300 px-2 py-0.5 text-zinc-600 hover:border-emerald-500 hover:text-emerald-700 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:text-emerald-400"
      >
        {busy ? t.receiptSending : t.receiptAdd}
      </button>
      {problem && <span className="text-red-600 dark:text-red-400">{t.receiptProblem[problem]}</span>}
    </div>
  );
}

/** The line's PCG account: Ventil's suggestion until the user types another number. */
function AccountBox({
  tx,
  choice,
  kind,
  legalForm,
  setChoice,
}: {
  tx: BankTx;
  choice: RowChoice;
  kind: Classification["kind"];
  legalForm: LegalForm;
  setChoice: (id: string, patch: Partial<RowChoice>) => void;
}) {
  const t = useT();
  const suggested = suggestAccount(tx, choice, kind, legalForm);
  const value = choice.account ?? suggested;
  const valid = isAccount(value);
  const own = choice.account !== undefined && choice.account !== suggested;
  const name = valid ? accountLabel(value) : t.accountInvalid;
  return (
    <label
      className="flex items-center gap-1.5 text-xs"
      title={`${t.accountHelp}\n${valid ? `${value} · ${name}` : name}${own ? `\n${t.accountSuggested(suggested, accountLabel(suggested))}` : ""}`}
    >
      <span className="text-zinc-500">{t.accountShort}</span>
      <input
        type="text"
        inputMode="numeric"
        list="ventil-accounts"
        aria-label={t.accountLabel}
        maxLength={10}
        value={value}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, "").slice(0, 10);
          setChoice(tx.id, { account: v === suggested ? undefined : v });
        }}
        onBlur={() => !isAccount(choice.account) && choice.account !== undefined && setChoice(tx.id, { account: undefined })}
        className={cx(
          "w-[4.5rem] rounded-md border bg-white px-1.5 py-1 font-mono text-xs tabular-nums dark:bg-zinc-950",
          !valid ? "border-red-400" : own ? "border-emerald-500" : "border-zinc-300 dark:border-zinc-700",
        )}
      />
      <span className="hidden max-w-36 truncate text-zinc-500 lg:inline">{name}</span>
    </label>
  );
}
