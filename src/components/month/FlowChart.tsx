"use client";

import { useEffect, useRef, useState } from "react";
import { eur } from "@/lib/format";
import { useT } from "../layout/LangProvider";
import { AnimatedNumber, cx } from "../ui";
import { round2 } from "@/lib/money";
import type { Dict } from "@/lib/i18n";
import type { MonthInput, MonthResult } from "@/lib/pockets";
import type { PocketGroup } from "./PocketCards";

export interface FlowItem {
  key: string;
  label: string;
  amount: number;
  /** Tailwind classes: `fill-…` for the chart, `bg-…` for the phone bar and the key. */
  fill: string;
  bg: string;
  /** A pocket transfer (labelled "→ its pocket") or what is left (emphasised). */
  kind: "pocket" | "left" | "out";
}

// Written out in full so Tailwind generates the classes.
const POCKET_FILL: Record<string, string> = { "bg-tva": "fill-tva", "bg-urssaf": "fill-urssaf", "bg-iscfe": "fill-iscfe" };
const LIGHT = { fill: "fill-zinc-300 dark:fill-zinc-600", bg: "bg-zinc-300 dark:bg-zinc-600" };

/** Where the month's money came from: one entry per source, only those above zero. */
export interface FlowSource {
  key: string;
  label: string;
  amount: number;
  /** Shade of the source's slice in the inflow bar and its key (`fill-…` and `bg-…`). */
  fill: string;
  bg: string;
}

// Greys from dark to light, so clients read first and the other sources stay quiet.
const SOURCE_SHADES = [
  { fill: "fill-zinc-800 dark:fill-zinc-200", bg: "bg-zinc-800 dark:bg-zinc-200" },
  { fill: "fill-zinc-600 dark:fill-zinc-400", bg: "bg-zinc-600 dark:bg-zinc-400" },
  { fill: "fill-zinc-500 dark:fill-zinc-500", bg: "bg-zinc-500 dark:bg-zinc-500" },
  { fill: "fill-zinc-400 dark:fill-zinc-600", bg: "bg-zinc-400 dark:bg-zinc-600" },
  { fill: "fill-zinc-300 dark:fill-zinc-700", bg: "bg-zinc-300 dark:bg-zinc-700" },
];

/** The month's flow: where the money came from, and where it went (expenses, pay, each pocket, other outflows, what is left). */
export function monthFlow(
  t: Dict,
  result: MonthResult,
  input: MonthInput,
  groups: PocketGroup[],
): { sources: FlowSource[]; items: FlowItem[] } {
  const raw: [string, string, number][] = [
    ["revenue", t.flowSrcRevenue, result.revenue.ttc],
    ["ccaIn", t.ccaIn, input.ccaIn ?? 0],
    ["dividendsIn", t.dividendsIn, input.dividendsIn ?? 0],
    ["loanIn", t.loanIn, input.loanIn ?? 0],
    ["capitalIn", t.capitalIn, input.capitalIn ?? 0],
    ["otherIn", t.otherIn, input.otherIn ?? 0],
    ["fromCash", t.flowFromCash, -result.spendable],
  ];
  const sources = raw
    .filter(([, , amount]) => amount > 0)
    .map(([key, label, amount], i): FlowSource => ({ key, label, amount, ...SOURCE_SHADES[Math.min(i, SOURCE_SHADES.length - 1)] }));
  const items: FlowItem[] = [
    { key: "exp", label: t.flowCharges, amount: result.expenses.ttc, ...LIGHT, kind: "out" },
    {
      key: "pay",
      label: t.flowPay,
      amount: result.netRemuneration,
      fill: "fill-zinc-400 dark:fill-zinc-500",
      bg: "bg-zinc-400 dark:bg-zinc-500",
      kind: "out",
    },
    ...groups.flatMap((g) =>
      g.members.map((m): FlowItem => ({
        key: m.name,
        label: m.name,
        amount: Math.max(0, m.amount),
        fill: POCKET_FILL[m.accent] ?? "fill-zinc-400",
        bg: m.accent,
        kind: "pocket",
      })),
    ),
    { key: "ccaOut", label: t.ccaOut, amount: input.ccaOut ?? 0, ...LIGHT, kind: "out" },
    { key: "otherOut", label: t.otherOut, amount: input.otherOut ?? 0, ...LIGHT, kind: "out" },
    { key: "left", label: t.flowLeft, amount: Math.max(0, result.spendable), fill: "fill-cash", bg: "bg-cash", kind: "left" },
  ];
  return { sources, items: items.filter((i) => i.amount > 0 || i.kind !== "out") };
}

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The amounts glide to their new values together, so the bands reshape smoothly as figures change. */
function useTweened(values: number[], duration = 450): number[] {
  const [shown, setShown] = useState(values);
  const from = useRef(values);
  const key = values.join("|");
  useEffect(() => {
    const start = from.current;
    if (reduced() || start.length !== values.length) {
      from.current = values;
      setShown(values);
      return;
    }
    let frame = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / duration);
      const e = 1 - Math.pow(1 - k, 3);
      const v = values.map((to, i) => start[i] + (to - start[i]) * e);
      from.current = v;
      setShown(v);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // On the render where a band appears or goes, the effect has not caught up yet.
  return shown.length === values.length ? shown : values;
}

/**
 * Where the month's money goes: one band from what came in to each destination (expenses, pay, each
 * pocket, what is left), sized by amount. The inflow bar is split by source (clients, CCA, dividends,
 * loan…), each named on the left when there is more than one. On phones, bars with a key instead.
 */
export function FlowChart({ sources, items }: { sources: FlowSource[]; items: FlowItem[] }) {
  const t = useT();
  const shown = useTweened(items.map((i) => Math.max(0, i.amount)));
  const shownSources = useTweened(sources.map((s) => s.amount));
  const sourceTotal = shownSources.reduce((x, y) => x + y, 0);
  // One source (the usual month: clients only) keeps the plain "Collected" heading and no key.
  const split = sources.length > 1;
  const inflowLabel = split || (sources[0] && sources[0].key !== "revenue") ? t.flowInTotal : t.flowIn;
  const total = shown.reduce((s, v) => s + v, 0);
  // Hovering a destination (band or label) lights its band and dims the others.
  const [hover, setHover] = useState<string | null>(null);
  // Thin bands get a stronger tint, or a pocket's colour would wash out to grey.
  const opacityOf = (it: FlowItem, h: number) => {
    const base = it.kind === "out" ? 0.14 : h < 6 ? 0.85 : h < 16 ? 0.55 : 0.32;
    if (!hover) return base;
    return hover === it.key ? Math.max(base, Math.min(0.6, base + 0.3)) : 0.06;
  };

  // Geometry (viewBox units). The right column holds the labels.
  const W = 760;
  const H = 330;
  const gap = 12;
  const visible = items.length;
  const usable = H - 24 - gap * (visible - 1);
  const scale = total > 0 ? usable / total : 0;
  const leftX = 210;
  const nodeW = 12;
  const rightX = 400;
  // Right column: label, then the amount aligned on its right edge, then "→ its pocket".
  const labelX = rightX + nodeW + 16;
  const amountX = W - 92;
  const fit = (label: string) => (label.length > 20 ? `${label.slice(0, 19).trimEnd()}…` : label);
  // Every amount above zero stays visible as at least a thin band.
  const MIN_H = 3;
  const heights = shown.map((v) => (v > 0 ? Math.max(MIN_H, v * scale) : 0));
  const leftH = heights.reduce((x, y) => x + y, 0);
  const leftTop = (H - leftH) / 2;
  const bands: { it: FlowItem; a0: number; a1: number; b0: number; b1: number; h: number }[] = [];
  let a = leftTop;
  let b = 12;
  for (const [i, it] of items.entries()) {
    const h = heights[i];
    bands.push({ it, a0: a, a1: a + h, b0: b, b1: b + h, h });
    a += h;
    b += h + gap;
  }
  const mid = (leftX + nodeW + rightX) / 2;
  // The inflow bar, sliced by source in the same order as the key.
  const slices: { src: FlowSource; y: number; h: number }[] = [];
  {
    let y = leftTop;
    for (const [i, src] of sources.entries()) {
      const h = sourceTotal > 0 ? (Math.max(0, shownSources[i] ?? 0) / sourceTotal) * leftH : 0;
      slices.push({ src, y, h });
      y += h;
    }
  }
  // Left text block: heading, total, then one row per source when split; centred on the chart.
  const ROW = 17;
  const blockH = 44 + (split ? 10 + sources.length * ROW : 0);
  const blockTop = H / 2 - blockH / 2;

  return (
    <figure aria-label={t.flowAria}>
      {/* Phones: one bar and a key. */}
      <div className="sm:hidden">
        <p className="text-xs text-zinc-500">{inflowLabel}</p>
        <p className="text-2xl font-medium tracking-tight">
          <AnimatedNumber value={round2(sources.reduce((x, y) => x + y.amount, 0))} format={eur} />
        </p>
        {split && (
          <>
            <div className="mt-3 flex h-1.5 gap-0.5 overflow-hidden rounded-sm">
              {sources.map((src, i) => (
                <span
                  key={src.key}
                  className={cx("h-full transition-[flex-grow] duration-500", src.bg)}
                  style={{ flexGrow: Math.max(0, shownSources[i] ?? 0) }}
                />
              ))}
            </div>
            <ul className="mt-2 space-y-1 text-xs text-zinc-500">
              {sources.map((src) => (
                <li key={src.key} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2">
                    <span className={cx("h-2 w-2 rounded-[2px]", src.bg)} aria-hidden />
                    {src.label}
                  </span>
                  <AnimatedNumber value={src.amount} format={eur} />
                </li>
              ))}
            </ul>
          </>
        )}
        <div className={cx("flex h-2.5 gap-0.5 overflow-hidden rounded-sm", split ? "mt-5" : "mt-3")}>
          {items.map((it, i) => (
            <span
              key={it.key}
              className={cx("h-full transition-[flex-grow] duration-500", it.bg)}
              style={{ flexGrow: Math.max(0, shown[i]) }}
            />
          ))}
        </div>
        <ul className="mt-3 space-y-1.5 text-sm">
          {items.map((it) => (
            <li key={it.key} className="flex items-center justify-between gap-3">
              <span className={cx("flex items-center gap-2", it.kind === "out" ? "text-zinc-500" : "font-medium")}>
                <span className={cx("h-2 w-2 rounded-[2px]", it.bg)} aria-hidden />
                {it.label}
              </span>
              <span
                className={cx(
                  it.kind === "out" && "text-zinc-500",
                  it.kind === "left" && "font-medium text-emerald-700 dark:text-emerald-400",
                )}
              >
                <AnimatedNumber value={it.amount} format={eur} />
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* Larger screens: the flow. */}
      <svg viewBox={`0 0 ${W} ${H}`} className="hidden h-auto w-full sm:block" role="img" aria-label={t.flowAria}>
        <title>
          {[...sources.map((src) => `${src.label} ${eur(src.amount)}`), "→", ...items.map((it) => `${it.label} ${eur(it.amount)}`)].join(
            ", ",
          )}
        </title>
        {bands.map(({ it, a0, a1, b0, b1, h }, i) => (
          <path
            key={it.key}
            d={`M${leftX + nodeW},${a0} C${mid},${a0} ${mid},${b0} ${rightX},${b0} L${rightX},${b1} C${mid},${b1} ${mid},${a1} ${leftX + nodeW},${a1} Z`}
            className={cx("flow-band transition-opacity duration-200", it.fill)}
            style={{ opacity: opacityOf(it, h), animationDelay: `${i * 70}ms` }}
            onMouseEnter={() => setHover(it.key)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
        {split ? (
          slices.map(({ src, y, h }) => <rect key={src.key} x={leftX} y={y} width={nodeW} height={Math.max(h, 0)} className={src.fill} />)
        ) : (
          <rect x={leftX} y={leftTop} width={nodeW} height={Math.max(leftH, 1)} rx={2} className="fill-zinc-800 dark:fill-zinc-300" />
        )}
        <text x={leftX - 14} y={blockTop + 14} textAnchor="end" className="fill-zinc-500 text-[13px]">
          {inflowLabel}
        </text>
        <text x={leftX - 14} y={blockTop + 40} textAnchor="end" className="fill-zinc-900 text-[20px] font-medium dark:fill-zinc-100">
          {eur(round2(total))}
        </text>
        {split &&
          sources.map((src, i) => {
            const y = blockTop + 44 + 10 + i * ROW + 12;
            return (
              <g key={src.key} className="text-[12px]">
                <rect x={0} y={y - 8} width={8} height={8} rx={2} className={src.fill} />
                <text x={14} y={y} className="fill-zinc-500">
                  {src.label}
                </text>
                <text x={leftX - 14} y={y} textAnchor="end" className="fill-zinc-600 dark:fill-zinc-400">
                  {eur(round2(shownSources[i] ?? 0))}
                </text>
              </g>
            );
          })}
        {bands.map(({ it, b0, h }, i) => {
          const y = b0 + Math.max(h, 2) / 2 + 5;
          return (
            <g
              key={it.key}
              onMouseEnter={() => setHover(it.key)}
              onMouseLeave={() => setHover(null)}
              className={cx("transition-opacity duration-200", hover && hover !== it.key && "opacity-40")}
            >
              {/* A wide invisible target, so the whole label row reacts. */}
              <rect x={rightX} y={b0 - gap / 2} width={W - rightX} height={Math.max(h, 2) + gap} className="fill-transparent" />
              <rect x={rightX} y={b0} width={nodeW} height={Math.max(h, 2)} rx={2} className={it.fill} />
              <text
                x={labelX}
                y={y}
                className={cx("text-[15px]", it.kind === "out" ? "fill-zinc-500" : "fill-zinc-900 font-medium dark:fill-zinc-100")}
              >
                {fit(it.label) !== it.label && <title>{it.label}</title>}
                {fit(it.label)}
              </text>
              <text
                x={amountX}
                y={y}
                textAnchor="end"
                className={cx("text-[15px]", it.kind === "out" ? "fill-zinc-500" : "font-medium", it.kind !== "out" && it.fill)}
              >
                {eur(round2(shown[i]))}
              </text>
              {hover === it.key && total > 0 ? (
                <text x={W - 4} y={y} textAnchor="end" className="fill-zinc-500 text-[12px]">
                  {Math.round((shown[i] / total) * 100)} %
                </text>
              ) : (
                it.kind === "pocket" && (
                  <text x={W - 4} y={y} textAnchor="end" className="fill-zinc-400 text-[12px] dark:fill-zinc-500">
                    {t.flowToPocket}
                  </text>
                )
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
