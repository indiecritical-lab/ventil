"use client";

import { useEffect, useRef, useState } from "react";
import { datePattern, formatDate, formatMonth, parseDate, parseMonth } from "@/lib/date-format";
import { useLang } from "./layout/LangProvider";
import { cx } from "./ui";

const baseClass =
  "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 pr-10 tabular-nums text-zinc-900 outline-none transition " +
  "focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";

type Props = {
  id?: string;
  /** ISO date ("2026-12-31") or month ("2026-12"), or "" when empty. */
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  /** Extra classes for the text box; give a text size (text-sm by default). */
  className?: string;
  /** Empty text is not passed on: the last valid value stays. */
  required?: boolean;
  "aria-label"?: string;
};

/**
 * Date field shown in the date format chosen in the settings (DD/MM/YYYY by default), whatever the browser's locale.
 * Typed text is parsed in that format; the calendar button opens the browser's own picker.
 */
export function DateInput(props: Props) {
  return <FormattedDate kind="date" {...props} />;
}

/** Month field ("12/2026"), same idea as DateInput. */
export function MonthInput(props: Props) {
  return <FormattedDate kind="month" {...props} />;
}

function FormattedDate({ kind, id, value, onChange, min, max, required, className, ...rest }: Props & { kind: "date" | "month" }) {
  const { t, lang, dateFormat } = useLang();
  const fmt = kind === "date" ? formatDate : formatMonth;
  const parse = kind === "date" ? parseDate : parseMonth;
  const pattern =
    kind === "date"
      ? datePattern(dateFormat, lang)
      : dateFormat === "ymd"
        ? lang === "fr"
          ? "AAAA-MM"
          : "YYYY-MM"
        : lang === "fr"
          ? "MM/AAAA"
          : "MM/YYYY";

  const [text, setText] = useState(() => fmt(value, dateFormat));
  // Follow outside changes (another field, the picker, a format switch) unless the text already says the same.
  useEffect(() => {
    if ((parse(text, dateFormat) ?? "") !== value) setText(fmt(value, dateFormat));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, dateFormat]);

  const native = useRef<HTMLInputElement>(null);
  // Browsers without a month picker (Firefox, desktop Safari) turn type="month" into a text box: no button then.
  const [pickerOk, setPickerOk] = useState(true);
  useEffect(() => {
    if (native.current && native.current.type !== kind) setPickerOk(false);
  }, [kind]);

  const inRange = (iso: string) => (!min || iso >= min) && (!max || iso <= max);
  const parsed = parse(text, dateFormat);
  const invalid = text.trim() !== "" && (parsed === null || !inRange(parsed));

  function type(v: string) {
    setText(v);
    const iso = parse(v, dateFormat);
    if (iso && inRange(iso)) onChange(iso);
    else if (v.trim() === "" && !required) onChange("");
  }

  function openPicker() {
    const el = native.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
      el.click();
    }
  }

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={pattern}
        value={text}
        onChange={(e) => type(e.target.value)}
        onBlur={() => {
          if (parsed && inRange(parsed)) setText(fmt(parsed, dateFormat));
          else if (required || text.trim() !== "") setText(fmt(value, dateFormat));
        }}
        aria-invalid={invalid || undefined}
        title={invalid ? t.invalidDate(pattern) : undefined}
        className={cx(baseClass, className ?? "text-sm", invalid && "border-red-500 focus:border-red-500 focus:ring-red-500/20")}
        aria-label={rest["aria-label"]}
      />
      <input
        ref={native}
        type={kind}
        tabIndex={-1}
        aria-hidden
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          if (e.target.value || !required) {
            onChange(e.target.value);
            setText(fmt(e.target.value, dateFormat));
          }
        }}
        className="pointer-events-none absolute right-0 bottom-0 h-full w-10 opacity-0"
      />
      {pickerOk && (
        <button
          type="button"
          onClick={openPicker}
          aria-label={t.openCalendar}
          title={t.openCalendar}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-xl text-zinc-400 transition hover:text-emerald-600 dark:hover:text-emerald-400"
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden>
            <path
              fillRule="evenodd"
              d="M5.75 2a.75.75 0 0 1 .75.75V4h7V2.75a.75.75 0 0 1 1.5 0V4h.25A2.75 2.75 0 0 1 18 6.75v8.5A2.75 2.75 0 0 1 15.25 18H4.75A2.75 2.75 0 0 1 2 15.25v-8.5A2.75 2.75 0 0 1 4.75 4H5V2.75A.75.75 0 0 1 5.75 2Zm-1 5.5c-.69 0-1.25.56-1.25 1.25v6.5c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25v-6.5c0-.69-.56-1.25-1.25-1.25H4.75Z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      )}
    </div>
  );
}
