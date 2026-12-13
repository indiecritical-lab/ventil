"use client";

import { eur, transferAmount } from "@/lib/format";
import type { TransferDone } from "@/lib/server/db";
import { useLang, useT } from "../layout/LangProvider";
import { AnimatedNumber, Card, CopyButton, InfoTip, cx, primaryButtonClass } from "../ui";
import type { PocketGroup } from "./PocketCards";
import { LOCALES } from "@/lib/i18n";

const CHECK = (
  <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3 w-3 animate-check" aria-hidden>
    <path d="M2 5.2 4.2 7.4 8 3" />
  </svg>
);

/**
 * Step 2 of the month: one row per transfer to a pocket sub-account. The next one to do is opened
 * with its copy buttons; a done one is ticked (remembered for the month) and can be unticked.
 */
export function TransferChecklist({
  groups,
  done,
  onToggle,
  error,
  loading,
}: {
  groups: PocketGroup[];
  done: TransferDone[];
  onToggle: (group: PocketGroup, done: boolean) => void;
  error: boolean;
  /** The ticks are still loading: placeholders instead of rows that would tick themselves a moment later. */
  loading?: boolean;
}) {
  const t = useT();
  const { lang } = useLang();
  const doneOf = (g: PocketGroup) => done.find((d) => d.pocket === g.holder);
  const todo = groups.filter((g) => g.amount > 0);
  const total = todo.reduce((s, g) => s + g.amount, 0);
  const sent = todo.reduce((s, g) => s + (doneOf(g) ? Math.min(g.amount, doneOf(g)!.amount) : 0), 0);
  const current = todo.find((g) => !doneOf(g));
  const share = total > 0 ? sent / total : 1;
  const r = 22;
  const circ = 2 * Math.PI * r;
  const fmtDate = (iso: string) =>
    new Intl.DateTimeFormat(LOCALES[lang], { day: "numeric", month: "short", timeZone: "Europe/Paris" }).format(new Date(iso));

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-1.5 font-medium">
            {t.transfersTitle}
            <InfoTip>{t.transfersInfo}</InfoTip>
          </h2>
          <p className="mt-0.5 text-sm text-zinc-500">{t.transfersProgress(eur(sent), eur(total))}</p>
        </div>
        <svg viewBox="0 0 56 56" className="h-14 w-14 shrink-0" aria-hidden>
          <circle cx="28" cy="28" r={r} fill="none" strokeWidth="5" className="stroke-zinc-100 dark:stroke-zinc-800" />
          <circle
            cx="28"
            cy="28"
            r={r}
            fill="none"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={`${circ * share} ${circ}`}
            transform="rotate(-90 28 28)"
            className="stroke-emerald-600 transition-[stroke-dasharray] duration-500 dark:stroke-emerald-400"
          />
          <text x="28" y="32" textAnchor="middle" className="fill-zinc-900 text-[12px] font-medium dark:fill-zinc-100">
            {Math.round(share * 100)}%
          </text>
        </svg>
      </div>

      {loading ? (
        <ul className="space-y-2" aria-busy>
          {groups.map((g) => (
            <li key={g.holder} className="h-12 animate-pulse rounded-lg bg-zinc-100 dark:bg-zinc-800/60" />
          ))}
        </ul>
      ) : (
        <ul className="space-y-2">
          {groups.map((g) => {
            const d = doneOf(g);
            const isCurrent = g === current;
            const nothing = g.amount <= 0;
            const changed = d && Math.abs(d.amount - g.amount) > 0.005;
            return (
              <li
                key={g.holder}
                className={cx(
                  "rounded-lg border px-4 py-3 transition-[background-color,border-color,padding] duration-300",
                  isCurrent
                    ? "border-zinc-300 bg-zinc-50 py-4 dark:border-zinc-700 dark:bg-zinc-800/50"
                    : "border-zinc-200 dark:border-zinc-800",
                  d && !changed && "border-transparent dark:border-transparent",
                )}
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={!!d}
                    aria-label={d ? `${t.undoDone} : ${g.name}` : `${t.markDone} : ${g.name}`}
                    disabled={nothing && !d}
                    onClick={() => onToggle(g, !d)}
                    className={cx(
                      "grid h-5 w-5 shrink-0 place-items-center rounded-md border transition",
                      d ? "border-emerald-600 bg-emerald-600 text-white" : "border-zinc-300 hover:border-emerald-600 dark:border-zinc-600",
                      nothing && !d && "opacity-40",
                    )}
                  >
                    {d && CHECK}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={cx("flex flex-wrap items-center gap-x-2 font-medium", d && !changed && "text-zinc-500")}>
                      <span className="flex items-center gap-1">
                        {g.members.map((m) => (
                          <span key={m.name} className={cx("h-2 w-2 rounded-[2px]", m.accent)} aria-hidden />
                        ))}
                      </span>
                      {g.name}
                      <span className="text-xs font-normal text-zinc-500">
                        {d ? t.doneOn(fmtDate(d.doneAt)) : nothing ? t.nothingToSend : !isCurrent ? t.nextUp : ""}
                      </span>
                    </p>
                  </div>
                  <p
                    className={cx(
                      "shrink-0 tabular-nums tracking-tight transition-[font-size,color] duration-300",
                      isCurrent ? "text-2xl font-medium sm:text-3xl" : "text-lg",
                      d && !changed && "text-zinc-400 line-through decoration-zinc-300 dark:decoration-zinc-600",
                      nothing && "text-zinc-400",
                    )}
                  >
                    <AnimatedNumber value={g.amount} format={eur} cents />
                  </p>
                </div>
                {/* Nothing to send: say why when a pocket was skipped on purpose (its warning). */}
                {nothing &&
                  !d &&
                  g.members
                    .filter((m) => m.warning)
                    .map((m) => (
                      <p key={m.name} className="mt-1 pl-8 text-xs font-medium text-amber-600 dark:text-amber-400">
                        {m.warning}
                      </p>
                    ))}
                {/* What to do for the open transfer; it slides open and shut as the transfers are ticked. */}
                <div
                  className={cx(
                    "grid transition-[grid-template-rows,opacity] duration-300 ease-out",
                    isCurrent ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                  )}
                  inert={!isCurrent}
                >
                  <div className="min-h-0 overflow-hidden">
                    <div className="mt-1 space-y-0.5 pl-8 text-xs leading-relaxed text-zinc-500">
                      {g.members.map((m) => (
                        <div key={m.name}>
                          {g.members.length > 1 && (
                            <span className="font-medium text-zinc-600 dark:text-zinc-300">
                              {m.name} {eur(Math.max(0, m.amount))} ·{" "}
                            </span>
                          )}
                          {m.detail}
                          {m.warning && <p className="font-medium text-amber-600 dark:text-amber-400">{m.warning}</p>}
                          {m.badge && <p className="text-zinc-600 dark:text-zinc-300">{m.badge}</p>}
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 pl-8">
                      <CopyButton text={transferAmount(g.amount)} label={t.amountOf(g.name)} caption={t.copyAmount} />
                      <CopyButton text={g.note} label={t.noteOf(g.name)} caption={g.note} />
                      <button type="button" onClick={() => onToggle(g, true)} className={cx("ml-auto", primaryButtonClass)}>
                        {t.markDone}
                      </button>
                    </div>
                  </div>
                </div>
                {changed && (
                  <p className="mt-2 pl-8 text-xs font-medium text-amber-700 dark:text-amber-400">
                    {t.amountChanged(eur(d.amount), `${g.amount > d.amount ? "+" : "−"}${eur(Math.abs(g.amount - d.amount))}`)}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!loading && !current && todo.length > 0 && (
        <p className="mt-4 text-sm font-medium text-emerald-700 dark:text-emerald-400">{t.transfersAllDone}</p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-xs text-red-600 dark:text-red-400">
          {t.transferFailed}
        </p>
      )}
    </Card>
  );
}
