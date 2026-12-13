"use client";

import { useEffect, useState } from "react";
import { effectiveSchedule } from "@/lib/legal-forms";
import { eur } from "@/lib/format";
import { isUrssafDebitMonth } from "@/lib/planning/projection";
import type { Settings, UrssafImposed } from "@/lib/pockets";
import { useT } from "../layout/LangProvider";
import { Help, Label, NumberInput, Segmented, Toggle, numberToInput, parseNumber, textInputClass } from "../ui";

/** Debit months of the URSSAF rhythm (quarterly: Feb, May, Aug, Nov). */
const debitMonths = (s: Settings) => {
  const schedule = effectiveSchedule(s.legalForm, s.urssafSchedule);
  return Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => isUrssafDebitMonth(schedule, m));
};

function DebitField({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(value ? numberToInput(value) : "");
  useEffect(() => {
    if ((parseNumber(text) ?? 0) !== value) setText(value ? numberToInput(value) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const n = text.trim() === "" ? 0 : parseNumber(text);
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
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
    </div>
  );
}

/**
 * The échéancier URSSAF actually sent (TNS): while it is on, the URSSAF pocket aims at those debits
 * instead of the pay reserve alone. Debits follow the URSSAF rhythm, which can be switched here.
 */
export function ImposedUrssafFields({ settings, onChange }: { settings: Settings; onChange: (patch: Partial<Settings>) => void }) {
  const t = useT();
  const u = settings.urssafImposed;
  const on = u.year > 0;
  const months = debitMonths(settings);
  const amountOf = (m: number) => u.debits.find((d) => d.month === m)?.amount ?? 0;
  const total = months.reduce((s, m) => s + amountOf(m), 0);
  const thisYear = new Date().getFullYear();
  const set = (patch: Partial<UrssafImposed>) => onChange({ urssafImposed: { ...u, ...patch } });
  const setAmount = (m: number, amount: number) =>
    set({ debits: months.map((x) => ({ month: x, amount: x === m ? amount : amountOf(x) })).filter((d) => d.amount > 0) });

  return (
    <div className="sm:col-span-2">
      <Toggle
        checked={on}
        onChange={(v) =>
          set(
            v
              ? {
                  year: new Date().getMonth() >= 9 ? thisYear + 1 : thisYear,
                  from: `${thisYear}-${String(new Date().getMonth() + 1).padStart(2, "0")}`,
                }
              : { year: 0 },
          )
        }
        label={t.imposedToggle}
      />
      {on && (
        <div className="mt-3 space-y-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <Label>{t.imposedYear}</Label>
              <Segmented
                label={t.imposedYear}
                options={[thisYear - 1, thisYear, thisYear + 1].map((y) => ({ value: y, label: String(y) }))}
                value={u.year}
                onChange={(y) => set({ year: y })}
              />
            </div>
            <div>
              <Label>{t.imposedRhythm}</Label>
              <Segmented
                label={t.imposedRhythm}
                options={[
                  { value: "quarterly" as const, label: t.dlQuarterlyUrssaf },
                  { value: "monthly5" as const, label: t.dlMonthly5 },
                  { value: "monthly20" as const, label: t.dlMonthly20 },
                ]}
                value={effectiveSchedule(settings.legalForm, settings.urssafSchedule) as "quarterly"}
                onChange={(v) => onChange({ urssafSchedule: v })}
              />
            </div>
            <div>
              <Label htmlFor="imposed-from" info={t.imposedFromInfo}>
                {t.imposedFrom}
              </Label>
              <select id="imposed-from" className={textInputClass} value={u.from ?? ""} onChange={(e) => set({ from: e.target.value })}>
                <option value="">{t.imposedFromStart}</option>
                {Array.from({ length: 16 }, (_, i) => {
                  const y = u.year - 1 + Math.floor((8 + i) / 12);
                  const m = ((8 + i) % 12) + 1;
                  return (
                    <option key={i} value={`${y}-${String(m).padStart(2, "0")}`}>
                      {t.months[m - 1]} {y}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
          <div className={months.length > 4 ? "grid grid-cols-3 gap-3 sm:grid-cols-4" : "grid grid-cols-2 gap-3 sm:grid-cols-4"}>
            {months.map((m) => (
              <DebitField
                key={m}
                id={`imposed-${m}`}
                label={t.imposedDebit(t.months[m - 1], u.year)}
                value={amountOf(m)}
                onChange={(v) => setAmount(m, v)}
              />
            ))}
          </div>
          <p className="text-sm text-zinc-700 dark:text-zinc-300">{t.imposedTotal(eur(total), u.year)}</p>
        </div>
      )}
      <Help>{on ? t.imposedHelpOn : t.imposedHelp}</Help>
    </div>
  );
}
