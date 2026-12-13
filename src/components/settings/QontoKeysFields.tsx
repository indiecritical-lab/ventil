"use client";

import { useEffect, useState } from "react";
import { useT } from "../layout/LangProvider";
import { Label, cx, linkButtonClass, textInputClass } from "../ui";

interface KeysStatus {
  login: string;
  hasSecret: boolean;
  ibans: string[];
  unreadable: boolean;
  keySource: "VENTIL_ENCRYPTION_KEY" | "SESSION_SECRET" | "file";
  test?: { ok: true; name: string } | { ok: false; error: string };
}

/** The current company's Qonto API keys (stored encrypted; the secret is never shown back). */
export function QontoKeysFields() {
  const t = useT();
  const [status, setStatus] = useState<KeysStatus | null>(null);
  const [form, setForm] = useState({ login: "", secret: "", ibans: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/qonto/keys")
      .then((r) => (r.ok ? r.json() : null))
      .then((s: KeysStatus | null) => {
        if (!s) return;
        setStatus(s);
        setForm({ login: s.login, secret: "", ibans: s.ibans.join(", ") });
      })
      .catch(() => {});
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/qonto/keys", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    }).catch(() => null);
    setBusy(false);
    if (!res) return setError(t.coError);
    const body = (await res.json().catch(() => null)) as (KeysStatus & { error?: string }) | null;
    if (!res.ok || !body) return setError(body?.error ?? t.coError);
    setStatus(body);
    setForm({ login: body.login, secret: "", ibans: body.ibans.join(", ") });
  }

  async function remove() {
    const res = await fetch("/api/qonto/keys", { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setError(t.coError);
    const s = (await res.json()) as KeysStatus;
    setStatus(s);
    setForm({ login: s.login, secret: "", ibans: s.ibans.join(", ") });
  }

  const secretSet = !!status?.hasSecret;
  return (
    <div className="sm:col-span-2">
      <h3 className="text-sm font-semibold">{t.qkTitle}</h3>
      <p className="mb-3 text-xs text-zinc-500">{t.qkHelp}</p>
      {status?.unreadable && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {t.qkUnreadable}
        </p>
      )}
      <form
        className="grid gap-3 sm:grid-cols-2"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div>
          <Label htmlFor="qkLogin">{t.qkLogin}</Label>
          <input
            id="qkLogin"
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            value={form.login}
            onChange={(e) => setForm({ ...form, login: e.target.value })}
            className={textInputClass}
          />
        </div>
        <div>
          <Label htmlFor="qkSecret" hint={secretSet ? t.qkSecretSet : undefined}>
            {t.qkSecret}
          </Label>
          <input
            id="qkSecret"
            type="password"
            autoComplete="new-password"
            maxLength={500}
            placeholder={secretSet ? "••••••••••••" : ""}
            value={form.secret}
            onChange={(e) => setForm({ ...form, secret: e.target.value })}
            className={textInputClass}
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="qkIbans" hint={t.qkIbansHint}>
            {t.qkIbans}
          </Label>
          <input
            id="qkIbans"
            spellCheck={false}
            value={form.ibans}
            onChange={(e) => setForm({ ...form, ibans: e.target.value })}
            className={cx(textInputClass, "font-mono")}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button
            type="submit"
            disabled={busy || !form.login.trim() || (!form.secret.trim() && !secretSet)}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? t.qkSaving : t.qkSave}
          </button>
          {secretSet && (
            <button type="button" onClick={remove} className={cx(linkButtonClass, "text-zinc-500 dark:text-zinc-400")}>
              {t.qkRemove}
            </button>
          )}
          <span
            aria-live="polite"
            className={cx("text-xs", status?.test && !status.test.ok ? "text-red-600" : "text-emerald-600 dark:text-emerald-400")}
          >
            {status?.test ? (status.test.ok ? t.qkOk(status.test.name) : t.qkFail(status.test.error)) : ""}
          </span>
        </div>
      </form>
      {error && (
        <p role="status" className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
      {status && <p className="mt-2 text-xs text-zinc-400">{t.qkKeySource[status.keySource]}</p>}
    </div>
  );
}
