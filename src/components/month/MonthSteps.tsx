"use client";

import { useT } from "../layout/LangProvider";
import { cx } from "../ui";

export type Step = 1 | 2 | 3;

/** The three steps of a month (enter, transfer, close), as tabs that also show where each one stands. */
export function MonthSteps({ step, onStep, status }: { step: Step; onStep: (s: Step) => void; status: { done: boolean; line: string }[] }) {
  const t = useT();
  const names = [t.stepEnter, t.stepTransfer, t.stepClose];
  return (
    <div
      role="tablist"
      aria-label={t.stepsAria}
      className="relative grid grid-cols-3 overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
    >
      {names.map((name, i) => {
        const n = (i + 1) as Step;
        const on = n === step;
        const { done, line } = status[i];
        return (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls="month-step"
            onClick={() => onStep(n)}
            className={cx(
              "relative flex min-w-0 items-center gap-2 px-2.5 py-2.5 text-left transition-colors sm:gap-3 sm:px-4 sm:py-3",
              i > 0 && "border-l border-zinc-200 dark:border-zinc-800",
              on ? "bg-zinc-50 dark:bg-zinc-800/50" : "hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30",
            )}
          >
            <span
              className={cx(
                "grid h-6 w-6 shrink-0 sm:h-7 sm:w-7 place-items-center rounded-md text-xs font-medium transition-colors",
                done
                  ? "bg-emerald-600 text-white"
                  : on
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800",
              )}
              aria-hidden
            >
              {done ? (
                <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3 w-3">
                  <path d="M2 5.2 4.2 7.4 8 3" />
                </svg>
              ) : (
                n
              )}
            </span>
            <span className="min-w-0">
              <span className={cx("block text-sm font-medium", !on && !done && "text-zinc-600 dark:text-zinc-300")}>{name}</span>
              <span className="hidden truncate text-xs text-zinc-500 sm:block">{line}</span>
            </span>
          </button>
        );
      })}
      {/* One indicator that slides to the step shown. */}
      <span
        className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-1/3 bg-zinc-900 transition-transform duration-300 ease-out dark:bg-zinc-100"
        style={{ transform: `translateX(${(step - 1) * 100}%)` }}
        aria-hidden
      />
    </div>
  );
}
