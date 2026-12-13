"use client";

import { useStorageKey } from "../layout/CompanyProvider";
import { useEffect, useState } from "react";
import type { Settings } from "@/lib/pockets";
import type { Entry } from "@/lib/server/db";
import {
  POCKETS,
  guessPocketAccounts,
  lastSaved,
  mainBalance,
  pocketBalances,
  pocketGap,
  pocketGroups,
  reconciledOpening,
  sumBalances,
  type Pocket,
  type PocketBalance,
} from "@/lib/planning/balances";
import { eur } from "@/lib/format";
import { monthLabel, type Dict } from "@/lib/i18n";
import { useT } from "../layout/LangProvider";
import { Card, InfoTip, NumberInput, cx, numberToInput, parseNumber } from "../ui";
import { readStoredJson, writeStored } from "@/lib/browser-store";

interface QAccount {
  id: string;
  name: string;
  balance: number;
}

const STORE = "ventil.pocketActual";
/** A checked balance: a pocket's sub-account (the holder of its group) or the main account. */
type Slot = Pocket | "main";

export const pocketName = (t: Dict, p: Pocket) => (p === "tva" ? t.pocketTva : p === "urssaf" ? t.pocketUrssaf : t.pocketIsCfe);
export const pocketColor: Record<Pocket, string> = {
  tva: "text-tva",
  urssaf: "text-urssaf",
  isCfe: "text-iscfe",
};

/** Expected pocket balances from the saved months against the real sub-account balances (typed or read from Qonto). */
export function PocketCheck({
  entries,
  settings,
  onSettings,
  qontoEnabled,
}: {
  entries: Entry[];
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  qontoEnabled: boolean;
}) {
  const t = useT();
  const storeKey = useStorageKey(STORE);
  const [actual, setActual] = useState<Record<Slot, string>>({ tva: "", urssaf: "", isCfe: "", main: "" });
  const [accounts, setAccounts] = useState<QAccount[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Typed balances survive a reload (this browser only).
  useEffect(() => {
    const saved = readStoredJson<Record<string, string>>(storeKey);
    if (saved) setActual((a) => ({ ...a, ...saved }));
  }, [storeKey]);
  function setOne(p: Slot, v: string) {
    setActual((a) => {
      const next = { ...a, [p]: v };
      writeStored(storeKey, JSON.stringify(next));
      return next;
    });
  }

  async function readQonto(refresh = false) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/qonto/balances${refresh ? "?refresh=1" : ""}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
        setError(
          body.code === "rate"
            ? t.qontoRateLimited
            : body.code === "auth"
              ? t.qontoAuthError
              : `${t.qontoError}${body.error ? ` (${body.error})` : ""}`,
        );
        return;
      }
      const list = ((await res.json()) as { accounts: QAccount[] }).accounts;
      setAccounts(list);
      // Link pockets that are not linked yet to the sub-account whose name matches, and save it.
      const guess = guessPocketAccounts(list, settings.pocketAccounts);
      if (guess) onSettings({ pocketAccounts: guess });
    } catch {
      setError(t.qontoError);
    } finally {
      setLoading(false);
    }
  }
  const [editing, setEditing] = useState<Slot | null>(null);
  useEffect(() => {
    if (qontoEnabled) readQonto();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qontoEnabled]);

  const last = lastSaved(entries);
  if (!last) {
    return (
      <Card className="p-5">
        <h2 className="font-semibold">{t.checkTitle}</h2>
        <p className="mt-2 text-sm text-zinc-500">{t.checkEmpty}</p>
      </Card>
    );
  }
  const balances = pocketBalances(entries, settings.pocketOpening);
  // Pockets sharing a sub-account are checked together against the holder's account; the main account
  // gets a column once its starting balance is set.
  const main = mainBalance(entries, settings.mainOpening);
  const columns: { slot: Slot; name: string; color: string; b: PocketBalance; detail: string }[] = pocketGroups(settings.pocketShare).map(
    (g) => {
      const b = sumBalances(g.members.map((p) => balances[p]));
      return {
        slot: g.holder,
        name: g.members.map((p) => pocketName(t, p)).join(" + "),
        color: pocketColor[g.members[0]],
        b,
        detail: t.expectedDetail(eur(b.opening), eur(b.provisioned), eur(b.paid)),
      };
    },
  );
  if (main)
    columns.push({
      slot: "main",
      name: t.mainTitle,
      color: "text-emerald-700 dark:text-emerald-400",
      b: { opening: main.opening, provisioned: main.spendable, paid: 0, expected: main.expected },
      detail: t.mainExpectedDetail(eur(main.opening), eur(main.spendable), main.months),
    });
  const accountOf = (slot: Slot) => (slot === "main" ? (settings.pocketAccounts.main ?? "") : settings.pocketAccounts[slot]);
  function reconcile(slot: Slot, b: PocketBalance, real: number) {
    if (slot === "main") onSettings({ mainOpening: { ...settings.mainOpening, amount: reconciledOpening(b, real) } });
    else onSettings({ pocketOpening: { ...settings.pocketOpening, [slot]: reconciledOpening(b, real) } });
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="flex items-center gap-1.5 font-semibold">
            {t.checkTitle}
            <InfoTip>{t.checkAssumption}</InfoTip>
          </h2>
          <p className="text-sm text-zinc-500">{t.checkSubtitle(monthLabel(t, last.year, last.month))}</p>
        </div>
        {qontoEnabled && (
          <button
            type="button"
            onClick={() => readQonto(true)}
            disabled={loading}
            className="rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            {loading ? t.qontoLoading : t.qontoFetch}
          </button>
        )}
        {!qontoEnabled && (
          <a href="#settings" className="text-sm font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">
            {t.qontoConnect}
          </a>
        )}
      </div>
      {error && <p className="px-5 pb-3 text-xs text-red-600">{error}</p>}

      <div
        className={cx(
          "grid gap-px border-t border-zinc-200 bg-zinc-200 dark:border-zinc-800 dark:bg-zinc-800",
          columns.length >= 4
            ? "md:grid-cols-2 xl:grid-cols-4"
            : columns.length === 3
              ? "md:grid-cols-3"
              : columns.length === 2
                ? "md:grid-cols-2"
                : "",
        )}
      >
        {columns.map(({ slot: p, name, color, b, detail }) => {
          const accountId = accountOf(p);
          const fromQonto = accounts?.find((a) => a.id === accountId);
          const typed = parseNumber(actual[p].replace(/^-/, ""));
          const negative = actual[p].trim().startsWith("-");
          const real = fromQonto ? fromQonto.balance : actual[p].trim() === "" || typed === null ? null : negative ? -typed : typed;
          const gap = pocketGap(b.expected, real);
          return (
            <div key={p} className="space-y-3 bg-white px-5 py-4 dark:bg-zinc-900">
              <p className={cx("text-sm font-semibold", color)}>{name}</p>
              <div>
                <p className="text-xs text-zinc-500">{t.expected}</p>
                <p className="text-xl font-semibold tabular-nums">{eur(b.expected)}</p>
                <p className="text-xs text-zinc-400">{detail}</p>
              </div>
              <div>
                <p className="mb-1 text-xs text-zinc-500">{t.actual}</p>
                {fromQonto && editing !== p && (
                  <p className="mb-1 text-xs text-zinc-400">
                    {t.qontoLinked(fromQonto.name)}{" "}
                    <button
                      type="button"
                      onClick={() => setEditing(p)}
                      className="font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400"
                    >
                      {t.qontoChange}
                    </button>
                  </p>
                )}
                {accounts && (!fromQonto || editing === p) && (
                  <select
                    aria-label={`${t.qontoAccount} ${name}`}
                    value={accountId}
                    onChange={(e) => {
                      onSettings({ pocketAccounts: { ...settings.pocketAccounts, [p]: e.target.value } });
                      setEditing(null);
                    }}
                    className="mb-2 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value="">{t.qontoNone}</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({eur(a.balance)})
                      </option>
                    ))}
                  </select>
                )}
                {fromQonto ? (
                  <p className="text-xl font-semibold tabular-nums">{eur(fromQonto.balance)}</p>
                ) : (
                  <NumberInput
                    id={`actual-${p}`}
                    value={actual[p]}
                    onChange={(v) => setOne(p, v)}
                    suffix="€"
                    invalid={actual[p].trim() !== "" && typed === null}
                  />
                )}
              </div>
              {gap !== null && (
                <div className="flex items-start justify-between gap-2">
                  <p
                    className={cx(
                      "text-sm",
                      Math.abs(gap) < 1
                        ? "text-emerald-600 dark:text-emerald-400"
                        : gap < 0
                          ? "text-red-600 dark:text-red-400"
                          : "text-amber-600 dark:text-amber-400",
                    )}
                  >
                    <span className="font-medium">{t.gap} : </span>
                    {Math.abs(gap) < 1 ? t.gapOk : gap < 0 ? t.gapUnder(eur(-gap)) : t.gapOver(eur(gap))}
                  </p>
                  {Math.abs(gap) >= 0.01 && real !== null && (
                    <button
                      type="button"
                      title={t.reconcileTitle}
                      onClick={() => reconcile(p, b, real)}
                      className="shrink-0 rounded-lg border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      {t.reconcile}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <OpeningFields settings={settings} onSettings={onSettings} />
    </Card>
  );
}

function OpeningFields({ settings, onSettings }: { settings: Settings; onSettings: (patch: Partial<Settings>) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(
    () => Object.fromEntries(POCKETS.map((p) => [p, numberToInput(settings.pocketOpening[p])])) as Record<Pocket, string>,
  );
  useEffect(() => {
    setText(Object.fromEntries(POCKETS.map((p) => [p, numberToInput(settings.pocketOpening[p])])) as Record<Pocket, string>);
  }, [settings.pocketOpening]);
  return (
    <div className="border-t border-zinc-200 px-5 py-3 dark:border-zinc-800">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
      >
        <span className={cx("transition", open && "rotate-90")}>›</span>
        {t.openingTitle}
      </button>
      {open && (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {POCKETS.map((p) => (
            <div key={p}>
              <label htmlFor={`opening-${p}`} className="mb-1 block text-xs text-zinc-500">
                {pocketName(t, p)}
              </label>
              <NumberInput
                id={`opening-${p}`}
                value={text[p]}
                suffix="€"
                invalid={parseNumber(text[p]) === null}
                onChange={(v) => {
                  setText((x) => ({ ...x, [p]: v }));
                  const n = parseNumber(v);
                  if (n !== null) onSettings({ pocketOpening: { ...settings.pocketOpening, [p]: n } });
                }}
              />
            </div>
          ))}
          <p className="text-xs text-zinc-400 sm:col-span-3">{t.openingInfo}</p>
        </div>
      )}
    </div>
  );
}
