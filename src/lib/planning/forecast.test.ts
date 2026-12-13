import { describe, expect, it } from "vitest";
import { forecastCash, type ForecastEntry } from "./forecast";
import { DEFAULT_INPUT, DEFAULT_SETTINGS, computeMonth, type Settings } from "../pockets";

const settings: Settings = { ...DEFAULT_SETTINGS, cfeExempt: true, firstExerciseEnd: 2027, urssafMinAnnual: 0 };

/** Saved months built with the real math, chaining the year's IS base. */
function saved(months: [number, number][], input = DEFAULT_INPUT): ForecastEntry[] {
  const out: ForecastEntry[] = [];
  for (const [year, month] of months) {
    const earlier = out.filter((e) => e.year === year);
    const prior = earlier.reduce((s, e) => s + e.isBase, 0);
    const r = computeMonth({ year, month, ...input }, settings, prior, {
      saved: earlier.reduce((s, e) => s + e.urssafPocket, 0),
      months: earlier.length,
    });
    out.push({ ...r, year, month, input: {} });
  }
  return out;
}

describe("forecastCash", () => {
  const entries = saved([
    [2026, 9],
    [2026, 10],
    [2026, 11],
  ]);

  it("repeats the average month when nothing else is known", () => {
    const f = forecastCash(entries, settings, [], "2026-12-10", 3)!;
    expect(f.months.map((m) => [m.year, m.month])).toEqual([
      [2026, 12],
      [2027, 1],
      [2027, 2],
    ]);
    expect(f.months[0].revenueTtc).toBe(12_000);
    expect(f.months[0].revenueFrom).toBe("average");
    expect(f.months[0].spendable).toBe(entries[2].spendable);
    expect(f.average).toMatchObject({ revenueTtc: 12_000, netPay: 3_500, months: 3 });
  });

  it("takes the TVA the pocket cannot cover out of the cash", () => {
    // Monthly CA3 on the 15th, pocket opening 0 and no TVA paid: Sep-Nov TVA (3 × 1,600) is overdue
    // but the pocket holds it; nothing comes out of the cash.
    const f = forecastCash(entries, settings, [], "2026-12-10", 2)!;
    expect(f.months[0].topUp).toBe(0);
    // Same, but the pocket was emptied (opening −4,800): the overdue TVA is paid from cash.
    const empty = forecastCash(entries, { ...settings, pocketOpening: { tva: -4_800, urssaf: 0, isCfe: 0 } }, [], "2026-12-10", 2)!;
    expect(empty.months[0].topUp).toBe(4_800);
    expect(empty.months[0].net).toBe(entries[2].spendable - 4_800);
  });

  it("raises revenue to the invoices due in the month, overdue ones counted now", () => {
    const invoices = [
      { amountTtc: 10_000, dueOn: "2026-11-30", paidOn: null },
      { amountTtc: 9_000, dueOn: "2026-12-20", paidOn: null },
      { amountTtc: 5_000, dueOn: "2027-01-15", paidOn: null },
      { amountTtc: 7_000, dueOn: "2027-01-15", paidOn: "2026-12-01" },
      { amountTtc: 1_000, dueOn: "2027-06-01", paidOn: null },
    ];
    const f = forecastCash(entries, settings, invoices, "2026-12-10", 2)!;
    expect(f.months[0]).toMatchObject({ invoiced: 19_000, revenueTtc: 19_000, revenueFrom: "invoices" });
    expect(f.months[1]).toMatchObject({ invoiced: 5_000, revenueTtc: 12_000, revenueFrom: "average" });
    expect(f.invoicedIn).toBe(24_000);
    expect(f.invoicedAfter).toBe(1_000);
    const only = forecastCash(entries, settings, invoices, "2026-12-10", 2, { basis: "invoices" })!;
    expect(only.months[1]).toMatchObject({ revenueTtc: 5_000, revenueFrom: "invoices" });
  });

  it("adds the starting cash and keeps saved months as they are", () => {
    const f = forecastCash(entries, settings, [], "2026-11-05", 2, { start: 1_000 })!;
    expect(f.months[0].saved).toBe(true);
    expect(f.months[0].cumulative).toBeCloseTo(1_000 + f.months[0].net, 2);
    expect(f.months[1].cumulative).toBeCloseTo(f.months[0].cumulative + f.months[1].net, 2);
  });

  it("needs a saved month", () => {
    expect(forecastCash([], settings, [], "2026-12-10", 3)).toBeNull();
  });
});
