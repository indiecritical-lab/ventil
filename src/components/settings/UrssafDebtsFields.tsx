"use client";

import { DateInput } from "../DateInput";
import { useEffect, useState } from "react";
import type { Settings, UrssafDebt } from "@/lib/pockets";
import { useT } from "../layout/LangProvider";
import { Label, NumberInput, linkButtonClass, numberToInput, parseNumber, textInputClass } from "../ui";

/** Same height as the amount field next to it. */
const fieldClass = textInputClass.replace("text-sm", "text-base");

const pad = (n: number) => String(n).padStart(2, "0");
/** The 5th of next month, a likely due date for a new debt. */
function defaultDue(): string {
  const d = new Date();
  const y = d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear();
  return `${y}-${pad(((d.getMonth() + 1) % 12) + 1)}-05`;
}

function Amount({ id, value, onChange }: { id: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(value ? numberToInput(value) : "");
  useEffect(() => {
    if ((parseNumber(text) ?? 0) !== value) setText(value ? numberToInput(value) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const n = text.trim() === "" ? 0 : parseNumber(text);
  return (
    <NumberInput
      id={id}
      value={text}
      suffix="€"
      invalid={n === null}
      onChange={(v) => {
        setText(v);
        const x = v.trim() === "" ? 0 : parseNumber(v);
        if (x !== null) onChange(x);
      }}
    />
  );
}

/** Debts owed to URSSAF on top of the debits (arrears): saved in the URSSAF pocket before their due date. */
export function UrssafDebtsFields({ settings, onChange }: { settings: Settings; onChange: (patch: Partial<Settings>) => void }) {
  const t = useT();
  const debts = settings.urssafDebts;
  const set = (next: UrssafDebt[]) => onChange({ urssafDebts: next });
  const update = (i: number, patch: Partial<UrssafDebt>) => set(debts.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  return (
    <div className="sm:col-span-2">
      <Label info={t.debtsInfo}>{t.debtsTitle}</Label>
      <div className="space-y-3">
        {debts.map((d, i) => (
          <div
            key={i}
            className="grid grid-cols-2 items-end gap-3 rounded-xl border border-zinc-200 p-3 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto] dark:border-zinc-800"
          >
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor={`debt-label-${i}`}>{t.debtLabel}</Label>
              <input
                id={`debt-label-${i}`}
                className={fieldClass}
                value={d.label}
                maxLength={100}
                onChange={(e) => update(i, { label: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor={`debt-amount-${i}`}>{t.debtAmount}</Label>
              <Amount id={`debt-amount-${i}`} value={d.amount} onChange={(v) => update(i, { amount: v })} />
            </div>
            <div>
              <Label htmlFor={`debt-due-${i}`}>{t.debtDue}</Label>
              <DateInput id={`debt-due-${i}`} className="text-base" required value={d.due} onChange={(v) => v && update(i, { due: v })} />
            </div>
            <div>
              <Label htmlFor={`debt-months-${i}`}>{t.debtMonths}</Label>
              <select
                id={`debt-months-${i}`}
                className={fieldClass}
                value={d.saveMonths}
                onChange={(e) => update(i, { saveMonths: Number(e.target.value) })}
              >
                {Array.from({ length: 12 }, (_, k) => k + 1).map((n) => (
                  <option key={n} value={n}>
                    {n} {t.debtMonthsUnit(n)}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className={`${linkButtonClass} pb-3 text-left`} onClick={() => set(debts.filter((_, j) => j !== i))}>
              {t.debtRemove}
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        className={`${linkButtonClass} mt-2`}
        onClick={() => set([...debts, { label: "", amount: 0, due: defaultDue(), saveMonths: 1 }])}
      >
        {t.debtAdd}
      </button>
    </div>
  );
}
