"use client";

import { useState } from "react";
import { useT } from "../layout/LangProvider";

/** Ends every session on every device (asks once before doing it). */
export function SignOutEverywhere() {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(false);

  async function signOutAll() {
    setError(false);
    const res = await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ everywhere: true }),
    }).catch(() => null);
    if (!res?.ok) return setError(true);
    window.location.assign("/login");
  }

  return (
    <div className="space-y-2 sm:col-span-2">
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.signOutEverywhereInfo}</p>
      <div className="flex flex-wrap items-center gap-2">
        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 transition hover:border-red-400 hover:text-red-700 dark:border-zinc-800 dark:text-zinc-200 dark:hover:text-red-400"
          >
            {t.signOutEverywhere}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={signOutAll}
              className="rounded-xl bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700"
            >
              {t.signOutEverywhereConfirm}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="px-2 text-sm text-zinc-500">
              {t.cancel}
            </button>
          </>
        )}
      </div>
      {error && (
        <p role="status" className="text-xs text-red-600">
          {t.signOutError}
        </p>
      )}
    </div>
  );
}
