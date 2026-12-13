"use client";

import { cx, primaryButtonClass } from "../ui";

/** The save button once the month is saved and unchanged: calm, with a check, rather than a faded green. */
const savedButtonClass =
  "inline-flex items-center gap-2 rounded-lg border border-emerald-600/30 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800 disabled:cursor-default dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300";

export function SaveButton({
  label,
  savedClean,
  disabled,
  onClick,
  className,
}: {
  label: string;
  savedClean: boolean;
  disabled: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx(savedClean ? savedButtonClass : primaryButtonClass, className)}
    >
      {savedClean && (
        <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5 animate-check" aria-hidden>
          <path d="M2 5.2 4.2 7.4 8 3" />
        </svg>
      )}
      {label}
    </button>
  );
}
