"use client";

import { useState } from "react";
import type { Invoice, InvoiceInput } from "@/lib/server/invoices";
import { eur } from "@/lib/format";
import { useDateFormat, useT } from "../layout/LangProvider";
import { DateInput } from "../DateInput";
import { formatDate } from "@/lib/date-format";
import { Card, InfoTip, NumberInput, cx, inputClass, numberToInput, parseNumber } from "../ui";
import { toCents, toEuros } from "@/lib/money";

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);

interface Form {
  id: number | null;
  client: string;
  number: string;
  amount: string;
  issuedOn: string;
  dueOn: string;
  note: string;
}

const blank = (today: string): Form => ({
  id: null,
  client: "",
  number: "",
  amount: "",
  issuedOn: today,
  dueOn: addDays(today, 30),
  note: "",
});

/** Invoices sent and not collected yet: add, edit, mark collected. They feed the cash forecast. */
export function InvoicesCard({ invoices, onChange, today }: { invoices: Invoice[]; onChange: (list: Invoice[]) => void; today: string }) {
  const t = useT();
  const dateFormat = useDateFormat();
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState(false);
  const [showPaid, setShowPaid] = useState(false);
  const unpaid = invoices.filter((i) => !i.paidOn);
  const paid = invoices.filter((i) => i.paidOn).slice(0, 10);
  const total = toEuros(unpaid.reduce((s, i) => s + toCents(i.amountTtc), 0));
  const overdue = toEuros(unpaid.filter((i) => i.dueOn < today).reduce((s, i) => s + toCents(i.amountTtc), 0));

  async function send(method: "POST" | "PUT" | "DELETE", id: number | null, body?: InvoiceInput) {
    try {
      const res = await fetch(`/api/invoices${id ? `?id=${id}` : ""}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error();
      onChange(await res.json());
      setError(false);
      return true;
    } catch {
      setError(true);
      return false;
    }
  }

  const strip = ({ id: _id, ...rest }: Invoice): InvoiceInput => rest;
  const amount = form ? parseNumber(form.amount) : null;
  const formOk = !!form && form.client.trim() !== "" && amount !== null && amount > 0 && !!form.dueOn;

  async function submit() {
    if (!form || !formOk) return;
    const body: InvoiceInput = {
      client: form.client.trim(),
      number: form.number.trim() || null,
      amountTtc: amount!,
      issuedOn: form.issuedOn || null,
      dueOn: form.dueOn,
      paidOn: form.id ? (invoices.find((i) => i.id === form.id)?.paidOn ?? null) : null,
      note: form.note.trim() || null,
    };
    if (await send(form.id ? "PUT" : "POST", form.id, body)) setForm(null);
  }

  const field = (k: keyof Form, label: string, type = "text") => (
    <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
      {label}
      {k === "amount" ? (
        <div className="mt-1 flex">
          <NumberInput
            id="inv-amount"
            value={form!.amount}
            onChange={(v) => setForm((f) => f && { ...f, amount: v })}
            suffix="€"
            invalid={amount === null}
          />
        </div>
      ) : type === "date" ? (
        <div className="mt-1">
          <DateInput
            className="text-base"
            required={k === "dueOn"}
            value={String(form![k] ?? "")}
            onChange={(v) => setForm((f) => f && { ...f, [k]: v })}
          />
        </div>
      ) : (
        <input
          type={type}
          value={String(form![k] ?? "")}
          onChange={(e) => setForm((f) => f && { ...f, [k]: e.target.value })}
          className={cx(inputClass, "mt-1")}
        />
      )}
    </label>
  );

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="flex items-center gap-1.5 font-semibold">
            {t.invTitle}
            <InfoTip>{t.invInfo}</InfoTip>
          </h2>
          <p className="text-sm text-zinc-500">{t.invSubtitle}</p>
        </div>
        {!form && (
          <button
            type="button"
            onClick={() => setForm(blank(today))}
            className="rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            {t.invAdd}
          </button>
        )}
      </div>

      {form && (
        <div className="grid gap-3 border-t border-zinc-200 px-5 py-4 sm:grid-cols-2 lg:grid-cols-6 dark:border-zinc-800">
          <div className="lg:col-span-2">{field("client", t.invClient)}</div>
          {field("number", t.invNumber)}
          {field("amount", t.invAmount)}
          {field("issuedOn", t.invIssued, "date")}
          {field("dueOn", t.invDue, "date")}
          <div className="sm:col-span-2 lg:col-span-4">{field("note", t.invNote)}</div>
          <div className="flex items-end justify-end gap-2 sm:col-span-2">
            <button
              type="button"
              onClick={() => setForm(null)}
              className="rounded-xl px-3 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!formOk}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {t.invSave}
            </button>
          </div>
        </div>
      )}
      {error && <p className="px-5 pb-3 text-xs text-red-600">{t.invError}</p>}

      {unpaid.length > 0 ? (
        <>
          <p className="border-t border-zinc-200 px-5 py-2 text-sm dark:border-zinc-800">
            <span className="font-semibold tabular-nums">{t.invTotal(eur(total), unpaid.length)}</span>
            {overdue > 0 && <span className="text-red-600 dark:text-red-400"> · {t.invOverdueTotal(eur(overdue))}</span>}
          </p>
          <ul className="divide-y divide-zinc-100 border-t border-zinc-200 dark:divide-zinc-800/60 dark:border-zinc-800">
            {unpaid.map((i) => {
              const d = days(today, i.dueOn);
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm">
                  <div className="min-w-0 flex-1 basis-48">
                    <span className="font-medium">{i.client}</span>
                    {i.number && <span className="text-zinc-500"> · {i.number}</span>}
                    {i.note && <span className="block truncate text-xs text-zinc-500">{i.note}</span>}
                  </div>
                  <div className="w-32 text-xs">
                    <span className="block text-zinc-500">
                      {t.invDue} {formatDate(i.dueOn, dateFormat)}
                    </span>
                    <span className={cx(d < 0 ? "font-medium text-red-600 dark:text-red-400" : "text-zinc-400")}>
                      {d < 0 ? t.invOverdue(-d) : t.invDueIn(d)}
                    </span>
                  </div>
                  <span className="w-28 text-right font-semibold tabular-nums">{eur(i.amountTtc)}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => send("PUT", i.id, { ...strip(i), paidOn: today })}
                      className="rounded-lg border border-emerald-600/40 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
                    >
                      ✓ {t.invPaid}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          id: i.id,
                          client: i.client,
                          number: i.number ?? "",
                          amount: numberToInput(i.amountTtc),
                          issuedOn: i.issuedOn ?? "",
                          dueOn: i.dueOn,
                          note: i.note ?? "",
                        })
                      }
                      className="rounded-lg px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      {t.invEdit}
                    </button>
                    <button
                      type="button"
                      onClick={() => send("DELETE", i.id)}
                      aria-label={t.invDelete}
                      title={t.invDelete}
                      className="rounded-lg px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-zinc-800"
                    >
                      ✕
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        !form && <p className="border-t border-zinc-200 px-5 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800">{t.invEmpty}</p>
      )}

      {paid.length > 0 && (
        <div className="border-t border-zinc-200 px-5 py-2 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setShowPaid((v) => !v)}
            className="text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
          >
            {showPaid ? "▾" : "▸"} {t.invShowPaid(paid.length)}
          </button>
          {showPaid && (
            <ul className="mt-1 space-y-1 pb-1 text-xs text-zinc-500">
              {paid.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-x-3">
                  <span className="flex-1">
                    {i.client}
                    {i.number && ` · ${i.number}`} · {t.invPaidOn(formatDate(i.paidOn!, dateFormat))}
                  </span>
                  <span className="tabular-nums">{eur(i.amountTtc)}</span>
                  <button
                    type="button"
                    onClick={() => send("PUT", i.id, { ...strip(i), paidOn: null })}
                    className="underline hover:text-zinc-800 dark:hover:text-zinc-200"
                  >
                    {t.invUnpay}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
