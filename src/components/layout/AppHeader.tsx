"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CompanySwitcher } from "./CompanySwitcher";
import { LangToggle, useT } from "./LangProvider";
import LogoutButton from "./LogoutButton";
import { ThemeToggle } from "./ThemeToggle";
import { cx } from "../ui";
import { BrandMark } from "./BrandMark";

/** Logo, page tabs (month / planning), the language, sign-out and theme buttons, and the settings gear. */
export function AppHeader({
  active,
  onSettings,
  settingsOpen,
}: {
  active: "month" | "plan";
  onSettings: () => void;
  settingsOpen?: boolean;
}) {
  const t = useT();
  const tabs = [
    { key: "month", href: "/", label: t.navMonth },
    { key: "plan", href: "/plan", label: t.navPlan },
  ] as const;
  // On wider screens the header stays at the top; a hairline appears once the page has scrolled under it.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header
      className={cx(
        "flex flex-wrap items-center justify-between gap-4 animate-rise",
        "sm:sticky sm:top-0 sm:z-30 sm:-mx-6 sm:px-6 sm:py-3 sm:transition-[background-color,border-color,box-shadow] sm:duration-300",
        "border-b border-transparent",
        scrolled && "sm:border-zinc-200/80 sm:bg-zinc-50/85 sm:backdrop-blur-md sm:dark:border-zinc-800/80 sm:dark:bg-zinc-950/80",
      )}
    >
      <div className="flex items-center gap-3">
        <Link href="/" aria-label="Ventil" className="rounded-lg transition hover:opacity-90">
          <BrandMark className="h-9 w-9" />
        </Link>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Ventil</h1>
          <div className="-ml-1.5">
            <CompanySwitcher />
          </div>
        </div>
      </div>
      <div className="contents sm:flex sm:items-center sm:gap-3">
        <nav className="order-3 flex w-full rounded-xl bg-zinc-100/80 p-1 ring-1 ring-zinc-200/60 backdrop-blur sm:order-none sm:inline-flex sm:w-auto dark:bg-zinc-800/80 dark:ring-zinc-700/40">
          {tabs.map((tab) => (
            <Link
              key={tab.key}
              href={tab.href}
              aria-current={active === tab.key ? "page" : undefined}
              className={cx(
                "flex-1 rounded-lg px-3 py-1.5 text-center text-sm font-medium transition sm:flex-none",
                active === tab.key
                  ? "bg-white text-emerald-700 shadow-sm dark:bg-zinc-950 dark:text-emerald-300"
                  : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200",
              )}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-1">
          <LangToggle />
          <LogoutButton />
          <ThemeToggle />
          <button
            type="button"
            onClick={onSettings}
            aria-label={t.openSettings}
            aria-haspopup="dialog"
            aria-expanded={settingsOpen ?? false}
            title={t.settings}
            className={cx(
              "group rounded-xl border p-2 transition",
              settingsOpen
                ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                : "border-zinc-200 text-zinc-600 hover:border-emerald-500/60 hover:bg-zinc-100 hover:text-emerald-700 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-emerald-300",
            )}
          >
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              className="h-5 w-5 transition-transform duration-500 group-hover:rotate-90"
              aria-hidden
            >
              <path
                fillRule="evenodd"
                d="M7.84 1.8A1 1 0 0 1 8.82 1h2.36a1 1 0 0 1 .98.8l.28 1.43c.5.2.96.46 1.39.78l1.38-.47a1 1 0 0 1 1.19.45l1.18 2.04a1 1 0 0 1-.2 1.25l-1.1.96a5.6 5.6 0 0 1 0 1.52l1.1.96a1 1 0 0 1 .2 1.25l-1.18 2.04a1 1 0 0 1-1.19.45l-1.38-.47c-.43.32-.9.58-1.39.78l-.28 1.43a1 1 0 0 1-.98.8H8.82a1 1 0 0 1-.98-.8l-.28-1.43a5.6 5.6 0 0 1-1.39-.78l-1.38.47a1 1 0 0 1-1.19-.45L2.42 13.2a1 1 0 0 1 .2-1.25l1.1-.96a5.6 5.6 0 0 1 0-1.52l-1.1-.96a1 1 0 0 1-.2-1.25L3.6 5.22a1 1 0 0 1 1.19-.45l1.38.47c.43-.32.9-.58 1.39-.78l.28-1.43ZM10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>
      </div>
    </header>
  );
}
