"use client";

import { useT } from "./LangProvider";

/** Sign-out button. Harmless when the password is turned off. */
export default function LogoutButton({ className }: { className?: string }) {
  const t = useT();
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.assign("/login");
  }
  return (
    <button
      type="button"
      onClick={logout}
      className={
        className ??
        "whitespace-nowrap rounded-lg px-2 py-1.5 text-sm text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
      }
    >
      {t.signOut}
    </button>
  );
}
