"use client";

import { rulesOf } from "@/lib/legal-forms";
import { useEffect, useRef, useState } from "react";
import { TMI_OPTIONS, cumulate, type Settings } from "@/lib/pockets";
import type { Entry } from "@/lib/server/db";
import { PFU_IR, PFU_SOCIAL, dividendAllowance, payCurve, payMix, simulatePay, type PayMix } from "@/lib/planning/pay";
import { projectYear } from "@/lib/planning/projection";
import { eur, pct } from "@/lib/format";
import { useT } from "../layout/LangProvider";
import { Card, InfoTip, Label, NumberInput, Segmented, cx, numberToInput, parseNumber } from "../ui";

/** Compares paying a budget as remuneration, as dividends, or the best mix of both. */
export function PaySimulator({
  entries,
  settings,
  onSettings,
}: {
  entries: Entry[];
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
}) {
  const t = useT();
  const year = new Date().getFullYear();
  // SARL/EURL gérant: TNS contributions on dividends above 10%. Elsewhere dividends only bear the PFU.
  const tnsDividends = rulesOf(settings.legalForm).dividendTnsRule;
  const projection = projectYear(entries, settings, year);
  const cca = cumulate(entries, settings.ccaOpening).at(-1)?.ccaBalance ?? settings.ccaOpening;
  const [budget, setBudget] = useState("10000");
  const [paid, setPaid] = useState("");
  const [profitText, setProfitText] = useState(projection ? numberToInput(Math.max(0, projection.projected.profit)) : "");
  const [capital, setCapital] = useState(numberToInput(settings.capitalSocial));
  useEffect(() => {
    if (parseNumber(capital) !== settings.capitalSocial) setCapital(numberToInput(settings.capitalSocial));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.capitalSocial]);

  const b = parseNumber(budget);
  const p = parseNumber(profitText);
  const d = parseNumber(paid);
  const valid = b !== null && b > 0 && p !== null && d !== null;
  const r = valid ? simulatePay({ budget: b, profit: p, dividendsPaid: d, cca }, settings) : null;
  const allowance = dividendAllowance({ cca, dividendsPaid: d ?? 0 }, settings);
  const [share, setShare] = useState(50);
  const simInput = valid ? { budget: b, profit: p, dividendsPaid: d, cca } : null;
  const mine = simInput ? payMix((simInput.budget * share) / 100, simInput, settings) : null;
  const curve = simInput ? payCurve(simInput, settings, 100) : [];

  const columns: [string, PayMix, boolean][] = r
    ? [
        [t.simAllPay, r.allPay, false],
        [t.simAllDiv, r.allDividends, false],
        [t.simMine(share), mine!, false],
        [t.simBest(Math.round((r.best.salaryCost / (b || 1)) * 100)), r.best, true],
      ]
    : [];

  if (settings.taxRegime === "IR")
    return (
      <Card>
        <div className="px-5 py-4">
          <h2 className="font-semibold">{t.simTitle}</h2>
          <p className="text-sm text-zinc-500">{t.simIrNote}</p>
        </div>
      </Card>
    );

  return (
    <Card>
      <div className="px-5 py-4">
        <h2 className="flex items-center gap-1.5 font-semibold">
          {t.simTitle}
          <InfoTip>{tnsDividends ? t.simInfo : t.simInfoFlat}</InfoTip>
        </h2>
        <p className="text-sm text-zinc-500">{t.simSubtitle}</p>
      </div>
      <div className="grid gap-4 border-t border-zinc-200 px-5 py-4 dark:border-zinc-800 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Label htmlFor="simBudget" info={t.simBudgetInfo}>
            {t.simBudget}
          </Label>
          <NumberInput id="simBudget" value={budget} onChange={setBudget} suffix="€" invalid={b === null} />
        </div>
        <div>
          <Label htmlFor="simProfit" info={t.simProfitInfo}>
            {t.simProfit(year)}
          </Label>
          <NumberInput id="simProfit" value={profitText} onChange={setProfitText} suffix="€" invalid={p === null} />
        </div>
        <div className={cx(!tnsDividends && "hidden")}>
          <Label htmlFor="simCapital" info={t.simCapitalInfo}>
            {t.simCapital}
          </Label>
          <NumberInput
            id="simCapital"
            value={capital}
            suffix="€"
            invalid={parseNumber(capital) === null}
            onChange={(v) => {
              setCapital(v);
              const n = parseNumber(v);
              if (n !== null) onSettings({ capitalSocial: n });
            }}
          />
        </div>
        <div>
          <Label htmlFor="simPaid" hint={t.optional}>
            {t.simPaid}
          </Label>
          <NumberInput id="simPaid" value={paid} onChange={setPaid} suffix="€" invalid={d === null} />
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <Label info={t.simTmiInfo}>{t.simTmi}</Label>
          <Segmented
            label={t.simTmi}
            options={TMI_OPTIONS.map((x) => ({ value: x, label: pct(x) }))}
            value={settings.tmi}
            onChange={(v) => onSettings({ tmi: v })}
          />
        </div>
        <p className={cx("text-xs text-zinc-500 sm:col-span-2 lg:col-span-4", !tnsDividends && "hidden")}>
          {t.simAllowance(eur(allowance), eur(settings.capitalSocial), eur(Math.max(0, cca)))}
        </p>
      </div>

      {r && b && (
        <div className="border-t border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <SplitChart
            curve={curve}
            share={share}
            best={r.best.salaryCost / b}
            allowanceShare={r.allowancePoint ? r.allowancePoint.salaryCost / b : null}
          />
          <label className="mt-3 flex items-center gap-3 text-sm">
            <span className="shrink-0 text-zinc-500">{t.simShare}</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={share}
              onChange={(e) => setShare(Number(e.target.value))}
              className="w-full accent-emerald-600"
              aria-valuetext={t.simShareValue(share)}
            />
            <span className="w-24 shrink-0 text-right tabular-nums">{t.simShareValue(share)}</span>
          </label>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShare(Math.round((r.best.salaryCost / b) * 100))}
              className="rounded-lg border border-zinc-200 px-2 py-1 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              {t.simGoBest}
            </button>
            {r.allowancePoint && (
              <button
                type="button"
                onClick={() => setShare(Math.round((r.allowancePoint!.salaryCost / b) * 100))}
                className="rounded-lg border border-zinc-200 px-2 py-1 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                {t.simGoAllowance(eur(r.allowancePoint.dividends))}
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            {(tnsDividends ? t.simWhy : t.simWhyFlat)(
              eur((1 / (1 + settings.urssafRate)) * (1 - 0.9 * settings.tmi)),
              eur((1 - settings.isReducedRate) * (1 - PFU_IR - PFU_SOCIAL)),
            )}
          </p>
        </div>
      )}

      {r && (
        <div className="grid gap-px border-t border-zinc-200 bg-zinc-200 dark:border-zinc-800 dark:bg-zinc-800 md:grid-cols-2 xl:grid-cols-4">
          {columns.map(([title, m, highlight]) => (
            <div key={title} className={cx("bg-white px-5 py-4 dark:bg-zinc-900", highlight && "bg-emerald-50/70 dark:bg-emerald-950/30")}>
              <p className={cx("text-sm font-semibold", highlight && "text-emerald-700 dark:text-emerald-400")}>{title}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{eur(m.inHand)}</p>
              <p className="text-xs text-zinc-500">{t.simInHand(pct(b ? m.inHand / b : 0))}</p>
              <dl className="mt-3 space-y-1 text-sm tabular-nums">
                {[
                  [t.simSalary, m.salaryCost],
                  [t.simNetPay, m.netPay],
                  [t.simDividends, m.dividends],
                  [t.simContrib, -m.contributions || 0],
                  [t.simExtraIs, -m.extraIs || 0],
                  [t.simIr, -m.incomeTax || 0],
                  [t.simPs, -m.socialLevies || 0],
                ].map(([label, v]) => (
                  <div key={label as string} className="flex justify-between gap-3">
                    <dt className="text-zinc-500">{label}</dt>
                    <dd>{eur(v as number)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}
      <p className="border-t border-zinc-200 px-5 py-3 text-xs leading-relaxed text-zinc-400 dark:border-zinc-800">
        {tnsDividends ? t.simFootnote : t.simFootnoteFlat}
      </p>
    </Card>
  );
}

/** Net in hand across the pay share of the budget: one line, the chosen split, the best one and the 10% limit. */
function SplitChart({
  curve,
  share,
  best,
  allowanceShare,
}: {
  curve: { share: number; inHand: number }[];
  share: number;
  best: number;
  allowanceShare: number | null;
}) {
  const t = useT();
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const H = 170;
  const pad = { l: 8, r: 8, t: 34, b: 22 };
  const ys = curve.map((c) => c.inHand);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const span = hi - lo || 1;
  const x = (f: number) => pad.l + f * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / span) * (H - pad.t - pad.b);
  const at = (f: number) => curve[Math.round(f * (curve.length - 1))];
  const path = curve.map((c, i) => `${i ? "L" : "M"}${x(c.share).toFixed(1)},${y(c.inHand).toFixed(1)}`).join(" ");
  const shown = hover ?? share / 100;
  const point = at(shown);
  return (
    <div className="relative" ref={box}>
      <p className="mb-1 text-xs text-zinc-500">{t.simChartTitle}</p>
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="block touch-none select-none"
        role="img"
        aria-label={t.simChartTitle}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const f = (((e.clientX - r.left) / r.width) * W - pad.l) / (W - pad.l - pad.r);
          setHover(Math.min(1, Math.max(0, Math.round(f * 100) / 100)));
        }}
        onPointerLeave={() => setHover(null)}
      >
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} className="stroke-zinc-200 dark:stroke-zinc-700" />
        {allowanceShare !== null && (
          <g>
            <line
              x1={x(allowanceShare)}
              x2={x(allowanceShare)}
              y1={pad.t}
              y2={H - pad.b}
              strokeDasharray="4 4"
              className="stroke-zinc-400"
            />
            <text
              x={x(allowanceShare) + (allowanceShare > 0.8 ? -4 : 4)}
              y={H - pad.b - 6}
              textAnchor={allowanceShare > 0.8 ? "end" : "start"}
              className="fill-zinc-500 text-[11px]"
            >
              {t.simLimit}
            </text>
          </g>
        )}
        <path d={path} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-emerald-600 dark:stroke-emerald-400" />
        <line x1={x(shown)} x2={x(shown)} y1={pad.t} y2={H - pad.b} className="stroke-zinc-300 dark:stroke-zinc-600" />
        <circle
          cx={x(best)}
          cy={y(at(best).inHand)}
          r={5}
          strokeWidth={2}
          className="fill-emerald-600 stroke-white dark:fill-emerald-400 dark:stroke-zinc-900"
        />
        <circle
          cx={x(point.share)}
          cy={y(point.inHand)}
          r={4.5}
          strokeWidth={2}
          className="fill-white stroke-emerald-700 dark:fill-zinc-900 dark:stroke-emerald-300"
        />
        <text x={pad.l} y={H - 6} className="fill-zinc-500 text-[11px]">
          {t.simAxisDiv}
        </text>
        <text x={W - pad.r} y={H - 6} textAnchor="end" className="fill-zinc-500 text-[11px]">
          {t.simAxisPay}
        </text>
      </svg>
      <div className="pointer-events-none absolute right-0 top-0 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs tabular-nums shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
        {t.simTip(Math.round(point.share * 100), eur(point.inHand))}
      </div>
    </div>
  );
}
