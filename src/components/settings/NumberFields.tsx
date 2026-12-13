"use client";

import { useEffect, useState } from "react";
import { Label, NumberInput, cx, numberToInput, parseNumber } from "../ui";

/** Percent text field bound to a 0..1 rate; commits only valid values. */
export function RateField({
  id,
  label,
  value,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (v: number) => void;
  hint?: string;
}) {
  const [text, setText] = useState(numberToInput(value * 100));
  useEffect(() => {
    if (parseNumber(text) !== Math.round(value * 10000) / 100) setText(numberToInput(value * 100));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const parsed = parseNumber(text);
  const invalid = parsed === null || parsed > 100;
  return (
    <div>
      <Label htmlFor={id} hint={hint}>
        {label}
      </Label>
      <NumberInput
        id={id}
        value={text}
        suffix="%"
        invalid={invalid}
        onChange={(v) => {
          setText(v);
          const n = parseNumber(v);
          if (n !== null && n <= 100) onChange(Math.round(n * 100) / 10000);
        }}
      />
    </div>
  );
}

/** Euro text field; commits only valid values. */
export function AmountField({
  id,
  label,
  value,
  onChange,
  hint,
  info,
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (v: number) => void;
  hint?: string;
  info?: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(numberToInput(value));
  useEffect(() => {
    if (parseNumber(text) !== value) setText(numberToInput(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const invalid = parseNumber(text) === null;
  return (
    <div className={cx(disabled && "pointer-events-none opacity-40")}>
      <Label htmlFor={id} hint={hint} info={info}>
        {label}
      </Label>
      <NumberInput
        id={id}
        value={text}
        suffix="€"
        invalid={invalid}
        onChange={(v) => {
          setText(v);
          const n = parseNumber(v);
          if (n !== null) onChange(n);
        }}
      />
    </div>
  );
}
