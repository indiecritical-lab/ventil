"use client";

import { useEffect, useState, type RefObject } from "react";
import { eur } from "@/lib/format";
import { useT } from "../layout/LangProvider";
import { cx } from "../ui";

/**
 * Phones and tablets only: while the pocket cards are off screen (typing in the form above them),
 * a bar pinned to the bottom shows the three transfers and the spendable cash; a tap scrolls to the cards.
 */
export function PhoneSummaryBar({
  target,
  tva,
  urssaf,
  isCfe,
  spendable,
  hidden,
}: {
  target: RefObject<HTMLElement | null>;
  tva: number;
  urssaf: number;
  isCfe: number;
  spendable: number;
  hidden?: boolean;
}) {
  const t = useT();
  const [targetVisible, setTargetVisible] = useState(true);
  useEffect(() => {
    // Hidden as soon as the top of the cards reaches the screen (and below them).
    const check = () => {
      const el = target.current;
      if (el) setTargetVisible(el.getBoundingClientRect().top < window.innerHeight - 40);
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [target]);
  if (hidden || targetVisible) return null;
  const items = [
    ["TVA", tva, "text-tva"],
    ["URSSAF", urssaf, "text-urssaf"],
    ["IS & CFE", isCfe, "text-iscfe"],
    [t.barSpendable, spendable, spendable < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"],
  ] as const;
  return (
    <button
      type="button"
      onClick={() => target.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
      aria-label={t.barAria}
      className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200 bg-white/95 px-3 pt-2 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur lg:hidden dark:border-zinc-800 dark:bg-zinc-900/95"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
    >
      <span className="mx-auto grid max-w-xl grid-cols-4 gap-2 text-left tabular-nums">
        {items.map(([label, value, color]) => (
          <span key={label} className="min-w-0">
            <span className={cx("block truncate text-[11px] font-medium", color)}>{label}</span>
            <span className="block truncate text-sm font-semibold">{eur(value)}</span>
          </span>
        ))}
      </span>
    </button>
  );
}
