"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useT } from "./layout/LangProvider";
import { round2 } from "@/lib/money";

/** Small shared UI primitives. */

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export function Card({ className, children, id, style }: { className?: string; children: ReactNode; id?: string; style?: CSSProperties }) {
  return (
    <section
      id={id}
      style={style}
      className={cx("rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900", className)}
    >
      {children}
    </section>
  );
}

/** Field label with an optional right-hand hint and an info tooltip. */
export function Label({ htmlFor, children, hint, info }: { htmlFor?: string; children: ReactNode; hint?: ReactNode; info?: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-end justify-between gap-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">
      <span className="leading-tight">
        <span className="inline-flex items-center gap-1.5">
          <label htmlFor={htmlFor}>{children}</label>
          {info && <InfoTip>{info}</InfoTip>}
        </span>
      </span>
      {hint && <span className="shrink-0 text-xs font-normal text-zinc-500">{hint}</span>}
    </div>
  );
}

/** Small "i" icon that shows an explanation on hover, keyboard focus or tap. */
export function InfoTip({ children }: { children: ReactNode }) {
  const t = useT();
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!pinned) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setPinned(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [pinned]);
  const open = pinned || hover;
  // Keep the bubble on screen: on a phone an icon near the edge would push half of it out.
  const tip = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!open || !tip.current) return setShift(0);
    const r = tip.current.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    setShift((shift) => {
      const left = r.left - shift;
      const right = r.right - shift;
      return left < 8 ? 8 - left : right > vw - 8 ? vw - 8 - right : 0;
    });
  }, [open]);
  return (
    <span ref={ref} className="relative inline-flex" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        type="button"
        aria-label={t.moreInfo}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={() => setPinned((v) => !v)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        className={cx(
          "grid h-4 w-4 place-items-center rounded-full text-zinc-400 transition hover:text-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-500",
          open && "text-emerald-600",
        )}
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden>
          <path
            fillRule="evenodd"
            d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-7-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM9 9a1 1 0 0 0 0 2v3a1 1 0 0 0 1 1h1a1 1 0 1 0 0-2v-3a1 1 0 0 0-1-1H9Z"
            clipRule="evenodd"
          />
        </svg>
      </button>
      {open && (
        <span
          ref={tip}
          id={id}
          role="tooltip"
          style={{ marginLeft: shift }}
          className="absolute left-1/2 top-full z-30 mt-2 w-64 origin-top animate-pop max-w-[calc(100vw-1rem)] -translate-x-1/2 rounded-xl border border-zinc-200 bg-white p-3 text-xs font-normal leading-relaxed text-zinc-600 shadow-lg dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
        >
          {children}
        </span>
      )}
    </span>
  );
}

/** Short explanation under a field. */
export function Help({ children }: { children: ReactNode }) {
  return <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">{children}</p>;
}

export const inputClass =
  "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-right tabular-nums outline-none transition " +
  "focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-zinc-700 dark:bg-zinc-950";

export const textInputClass =
  "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-zinc-700 dark:bg-zinc-950";

export const linkButtonClass = "text-xs font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400";

/** Decimal text input that accepts "1 234,56" or "1234.56". */
export function NumberInput({
  id,
  value,
  onChange,
  suffix,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  suffix?: string;
  invalid?: boolean;
}) {
  return (
    <div className="relative min-w-0 flex-1">
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid || undefined}
        className={cx(
          inputClass,
          suffix && (suffix.length > 2 ? "pr-14" : "pr-8"),
          invalid && "border-red-500 focus:border-red-500 focus:ring-red-500/20",
        )}
      />
      {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-zinc-400">{suffix}</span>}
    </div>
  );
}

export function parseNumber(s: string): number | null {
  const cleaned = s.replace(/[\s  €%]/g, "").replace(",", ".");
  if (cleaned === "") return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Renders a number for an input box without trailing zeros noise. */
export function numberToInput(n: number): string {
  return String(round2(n)).replace(".", ",");
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            "rounded-lg px-3 py-1.5 text-sm font-medium transition",
            o.value === value
              ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-950 dark:text-zinc-100"
              : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-3 text-left text-sm text-zinc-700 dark:text-zinc-300"
    >
      <span
        className={cx("relative h-6 w-11 shrink-0 rounded-full transition", checked ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-700")}
      >
        <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-5.5" : "left-0.5")} />
      </span>
      {label}
    </button>
  );
}

export function CopyButton({ text, label, caption }: { text: string; label: string; caption: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard API needs HTTPS; fall back for plain-HTTP LAN access.
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={t.copyAria(label)}
      title={text}
      className={cx(
        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95",
        copied
          ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
          : "border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800",
      )}
    >
      {copied ? (
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 animate-check" aria-hidden>
          <path
            fillRule="evenodd"
            d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L8 12.6l7.3-7.3a1 1 0 0 1 1.4 0Z"
            clipRule="evenodd"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
          <path d="M7 3a2 2 0 0 0-2 2v1H4a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-1h1a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2H7Zm6 12v1H4V8h1v5a2 2 0 0 0 2 2h6Zm1-2H7V5h7v8Z" />
        </svg>
      )}
      {copied ? t.copied : caption}
    </button>
  );
}

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A number that glides to its new value (about half a second) instead of jumping, so a change in
 * the inputs is easy to follow. Shown at once on first render and for people who ask for less motion.
 */
export function AnimatedNumber({
  value,
  format,
  duration = 500,
  cents,
}: {
  value: number;
  format: (n: number) => string;
  duration?: number;
  cents?: boolean;
}) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const frame = useRef<number>(undefined);
  useEffect(() => {
    const start = from.current;
    if (start === value || prefersReducedMotion()) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = k === 1 ? value : round2(start + (value - start) * eased);
      from.current = v;
      setShown(v);
      if (k < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current!);
  }, [value, duration]);
  // Screen readers get the final figure, not every step.
  return (
    <>
      <span aria-hidden>{cents ? <SmallCents text={format(shown)} /> : format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}

/** Entrance delay for the n-th block of a page (with `animate-rise`). */
export const riseDelay = (n: number) => ({ animationDelay: `${n * 60}ms` });

/** Primary action button style (brand green, lifts a little on hover). */
export const primaryButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700 active:scale-[0.99] " +
  "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-emerald-600";

/** "18 886,25 €" with the cents and the currency a little smaller and lighter, for headline amounts. */
function SmallCents({ text }: { text: string }) {
  const i = text.lastIndexOf(",");
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <span className="text-[0.62em] font-normal tracking-normal text-zinc-400 dark:text-zinc-500">{text.slice(i)}</span>
    </>
  );
}
