import { describe, expect, it } from "vitest";
import {
  DEFAULT_INPUT,
  DEFAULT_SETTINGS,
  ccaPosition,
  computeIsCents,
  computeMonth,
  computeMonthAfter,
  cumulate,
  imposedShareCents,
  imposedTarget,
  type EarlierMonth,
  type Settings,
  priorProfitFor,
  priorUrssafFor,
  URSSAF_MIN_ANNUAL_2026,
  splitAmount,
  type MonthInput,
} from ".";
import { assetMonthCents, depreciationFor, priorAssetsFor } from ".";
import { round2 } from "../money";

const base: MonthInput = { year: 2026, month: 1, ...DEFAULT_INPUT };

describe("splitAmount", () => {
  it("splits TTC at 20%", () => {
    expect(splitAmount(12_000, "TTC", 0.2)).toEqual({ ht: 10_000, tva: 2_000, ttc: 12_000 });
  });
  it("splits HT at 20%", () => {
    expect(splitAmount(10_000, "HT", 0.2)).toEqual({ ht: 10_000, tva: 2_000, ttc: 12_000 });
  });
  it("handles 5.5% and 10%", () => {
    expect(splitAmount(1_055, "TTC", 0.055)).toEqual({ ht: 1_000, tva: 55, ttc: 1_055 });
    expect(splitAmount(1_000, "HT", 0.1)).toEqual({ ht: 1_000, tva: 100, ttc: 1_100 });
  });
  it("handles 0% TVA", () => {
    expect(splitAmount(500, "TTC", 0)).toEqual({ ht: 500, tva: 0, ttc: 500 });
  });
  it("keeps HT + TVA = TTC to the cent on awkward amounts", () => {
    const s = splitAmount(99.99, "TTC", 0.2);
    expect(Math.round((s.ht + s.tva) * 100)).toBe(9999);
  });
});

describe("computeMonth with the default example", () => {
  const r = computeMonth(base, DEFAULT_SETTINGS, 0);

  it("TVA pocket = collectée - déductible", () => {
    expect(r.revenue.tva).toBe(2_000);
    expect(r.expenses.tva).toBe(400);
    expect(r.tvaPocket).toBe(1_600);
  });
  it("URSSAF pocket = net rem x 45%", () => {
    expect(r.urssafPocket).toBe(1_575);
  });
  it("IS & CFE pocket = (10000 - 2000 - 3500 - 1575) x 15% + 100", () => {
    expect(r.isBase).toBe(2_925);
    expect(r.isAmount).toBe(438.75);
    expect(r.cfeProvision).toBe(100);
    expect(r.isCfePocket).toBe(538.75);
  });
  it("spendable = TTC in - TTC out - net rem - pockets", () => {
    expect(r.totalPockets).toBe(3_713.75);
    expect(r.spendable).toBe(2_386.25);
  });
});

describe("computeMonth options", () => {
  it("gives the same result when amounts are entered HT", () => {
    const ht = computeMonth({ ...base, revenue: 10_000, revenueBasis: "HT", expenses: 2_000, expensesBasis: "HT" });
    const ttc = computeMonth(base);
    expect(ht).toEqual(ttc);
  });
  it("uses the ACRE preset rate", () => {
    const r = computeMonth(base, { ...DEFAULT_SETTINGS, urssafRate: 0.3 });
    expect(r.urssafPocket).toBe(1_050);
    expect(r.isBase).toBe(3_450);
  });
  it("sets CFE to 0 when exempt", () => {
    const r = computeMonth(base, { ...DEFAULT_SETTINGS, cfeExempt: true });
    expect(r.cfeProvision).toBe(0);
    expect(r.isCfePocket).toBe(438.75);
  });
  it("owes no IS on a loss month but still provisions CFE", () => {
    const r = computeMonth({ ...base, revenue: 1_200 });
    expect(r.isBase).toBeLessThan(0);
    expect(r.isAmount).toBe(0);
    expect(r.isCfePocket).toBe(100);
  });
  it("lets the TVA pocket go negative on a TVA credit month", () => {
    const r = computeMonth({ ...base, revenue: 0, expenses: 1_200 });
    expect(r.tvaPocket).toBe(-200);
  });
  it("uses a separate expenses TVA rate when given", () => {
    const r = computeMonth({ ...base, expenses: 1_100, expensesTvaRate: 0.1 });
    expect(r.expenses).toEqual({ ht: 1_000, tva: 100, ttc: 1_100 });
    expect(r.tvaPocket).toBe(1_900);
  });
  it("applies a 0% TVA rate to both sides", () => {
    const r = computeMonth(base, { ...DEFAULT_SETTINGS, tvaRate: 0 });
    expect(r.tvaPocket).toBe(0);
    expect(r.revenue.ht).toBe(12_000);
  });
});

describe("IS threshold (progressive 15% / 25%)", () => {
  it("splits the month that crosses the threshold", () => {
    const r = computeMonth(base, DEFAULT_SETTINGS, 41_000);
    expect(r.isReducedPart).toBe(1_500);
    expect(r.isNormalPart).toBe(1_425);
    expect(r.isAmount).toBe(225 + 356.25);
  });
  it("taxes everything at 25% once the threshold is passed", () => {
    const r = computeMonth(base, DEFAULT_SETTINGS, 50_000);
    expect(r.isReducedPart).toBe(0);
    expect(r.isAmount).toBe(731.25);
  });
  it("treats a negative year-to-date profit as 0", () => {
    const r = computeMonth(base, DEFAULT_SETTINGS, -5_000);
    expect(r.isAmount).toBe(438.75);
  });
  it("computeIsCents works in cents", () => {
    expect(computeIsCents(100_000, 0, DEFAULT_SETTINGS)).toEqual({ reduced: 100_000, normal: 0, amount: 15_000 });
  });
});

describe("history helpers", () => {
  const months = [1, 2, 3].map((month) => {
    const r = computeMonth({ ...base, month, urssafDebitPaid: 500 });
    return { year: 2026, month, ...r };
  });
  const rows = [...months, { ...months[0], year: 2027, month: 1 }];

  it("priorProfitFor sums earlier months of the same year only", () => {
    expect(priorProfitFor(rows, 2026, 3)).toBe(5_850);
    expect(priorProfitFor(rows, 2027, 1)).toBe(0);
  });

  it("cumulate keeps running totals and the URSSAF buffer", () => {
    const c = cumulate([...rows].reverse());
    expect(c.map((x) => `${x.row.year}-${x.row.month}`)).toEqual(["2026-1", "2026-2", "2026-3", "2027-1"]);
    expect(c[2].urssafSaved).toBe(4_725);
    expect(c[2].urssafDebitsPaid).toBe(1_500);
    expect(c[2].urssafBuffer).toBe(3_225);
    expect(c[2].profitYtd).toBe(8_775);
    expect(c[3].profitYtd).toBe(2_925);
    expect(c[3].urssafBuffer).toBe(4_300);
  });
});

describe("CCA tracking", () => {
  const row = (month: number, ccaIn: number, ccaOut: number) => ({ year: 2026, month, ccaIn, ccaOut });
  it("computes the balance before and after a month and flags over-repayment", () => {
    const rows = [row(1, 3_000, 0), row(3, 0, 1_000)];
    const p = ccaPosition(rows, 500, 2026, 2, 0, 2_000);
    expect(p).toMatchObject({ before: 3_500, available: 3_500, after: 1_500, laterLow: 500, overdrawn: false });
    expect(ccaPosition(rows, 500, 2026, 2, 0, 3_000).laterLow).toBe(-500);
    expect(ccaPosition(rows, 500, 2026, 2, 0, 3_500.01).overdrawn).toBe(true);
  });
  it("adds a running CCA balance to the history", () => {
    const base = { isBase: 0, tvaPocket: 0, urssafPocket: 0, isCfePocket: 0, spendable: 0, urssafDebitPaid: 0 };
    const c = cumulate(
      [
        { ...base, ...row(2, 0, 400) },
        { ...base, ...row(1, 1_000, 0) },
      ],
      100,
    );
    expect(c.map((x) => x.ccaBalance)).toEqual([1_100, 700]);
  });
});

describe("URSSAF minimum contribution floor", () => {
  const zeroPay = { ...base, netRemuneration: 0 };

  it("defaults to the 2026 minimum", () => {
    expect(DEFAULT_SETTINGS.urssafMinAnnual).toBe(URSSAF_MIN_ANNUAL_2026);
    expect(URSSAF_MIN_ANNUAL_2026).toBe(1_255);
  });

  it("sets aside 1/12 of the annual minimum in a month with no pay", () => {
    const r = computeMonth(zeroPay);
    expect(r.urssafFromPay).toBe(0);
    expect(r.urssafPocket).toBe(104.58);
    expect(r.urssafFloorTopUp).toBe(104.58);
    expect(r.urssafMinYtd).toBe(104.58);
  });

  it("is absorbed, not added, when pay covers it", () => {
    const r = computeMonth(base);
    expect(r.urssafPocket).toBe(1_575);
    expect(r.urssafFloorTopUp).toBe(0);
  });

  it("only tops up the gap when pay covers part of the minimum", () => {
    const r = computeMonth({ ...base, netRemuneration: 100 }); // 45 € from pay
    expect(r.urssafFromPay).toBe(45);
    expect(r.urssafFloorTopUp).toBe(59.58);
    expect(r.urssafPocket).toBe(104.58);
  });

  it("compares year to date: earlier high-pay months absorb later zero-pay months", () => {
    const r = computeMonth({ ...zeroPay, month: 3 }, DEFAULT_SETTINGS, 0, { saved: 1_575, months: 2 });
    expect(r.urssafMinYtd).toBe(313.75);
    expect(r.urssafPocket).toBe(0);
    expect(r.urssafFloorTopUp).toBe(0);
  });

  it("catches up when earlier months saved less than the minimum", () => {
    const r = computeMonth({ ...zeroPay, month: 3 }, DEFAULT_SETTINGS, 0, { saved: 50, months: 2 });
    expect(r.urssafPocket).toBe(263.75);
  });

  it("can be turned off with 0", () => {
    expect(computeMonth(zeroPay, { ...DEFAULT_SETTINGS, urssafMinAnnual: 0 }).urssafPocket).toBe(0);
  });

  it("lowers the IS base by the top-up and keeps spendable consistent", () => {
    const r = computeMonth(zeroPay);
    expect(r.isBase).toBe(7_895.42);
    expect(r.spendable).toBe(round(12_000 - 2_400 - r.tvaPocket - r.urssafPocket - r.isCfePocket));
  });

  it("a full year with no pay sets aside the whole annual minimum", () => {
    const rows: { year: number; month: number; urssafPocket: number }[] = [];
    for (let m = 1; m <= 12; m++) {
      const r = computeMonth({ ...zeroPay, month: m }, DEFAULT_SETTINGS, 0, priorUrssafFor(rows, 2026, m));
      rows.push({ year: 2026, month: m, urssafPocket: r.urssafPocket });
    }
    expect(Math.round(rows.reduce((s, r) => s + r.urssafPocket, 0) * 100) / 100).toBe(1_255);
  });

  it("priorUrssafFor counts only earlier months of the same year", () => {
    const rows = [
      { year: 2025, month: 12, urssafPocket: 999 },
      { year: 2026, month: 1, urssafPocket: 100 },
      { year: 2026, month: 2, urssafPocket: 50.5 },
      { year: 2026, month: 4, urssafPocket: 7 },
    ];
    expect(priorUrssafFor(rows, 2026, 3)).toEqual({ saved: 150.5, months: 2 });
  });
});

const round = (x: number) => Math.round(x * 100) / 100;

describe("equipment depreciation (immobilisations)", () => {
  const laptop = { label: "MacBook", amountHt: 2_400, years: 3 };
  // Default month + a 2,400 € HT laptop (2,880 € TTC) inside the expenses.
  const withLaptop = { year: 2026, month: 3, ...DEFAULT_INPUT, expenses: 2_400 + 2_880, assets: [laptop] };

  it("keeps TVA and spendable on the full purchase, but deducts only 1/36 for IS", () => {
    const plain = computeMonth({ year: 2026, month: 3, ...DEFAULT_INPUT, expenses: 2_400 + 2_880 });
    const r = computeMonth(withLaptop);
    expect(r.tvaPocket).toBe(plain.tvaPocket); // 480 € TVA recovered at once
    expect(r.assetsHt).toBe(2_400);
    expect(r.depreciation).toBe(66.67);
    expect(r.isBase).toBe(round2(plain.isBase + 2_400 - 66.67));
    expect(r.spendable).toBe(round2(plain.spendable - (r.isCfePocket - plain.isCfePocket)));
  });

  it("matches the no-equipment default when the asset is depreciated in one month", () => {
    const oneMonth = computeMonth({ ...withLaptop, assets: [{ ...laptop, years: 1 / 12 }] });
    const plain = computeMonth({ year: 2026, month: 3, ...DEFAULT_INPUT, expenses: 2_400 + 2_880 });
    expect(oneMonth.isBase).toBe(plain.isBase);
  });

  it("spreads the exact HT price over years × 12 months, across years", () => {
    const a = { ...laptop, amountHt: 1_000, year: 2026, month: 11 };
    let total = 0;
    for (let i = 0; i < 40; i++) {
      const y = 2026 + Math.floor((10 + i) / 12);
      const m = ((10 + i) % 12) + 1;
      total += assetMonthCents(a, y, m);
    }
    expect(total).toBe(100_000);
    expect(assetMonthCents(a, 2026, 10)).toBe(0);
    expect(assetMonthCents(a, 2029, 10)).toBe(2_778); // last of 36 months
    expect(assetMonthCents(a, 2029, 11)).toBe(0);
  });

  it("carries earlier months' assets into later months", () => {
    const rows = [{ year: 2026, month: 3, input: { assets: [laptop] } }];
    const prior = priorAssetsFor(rows, 2027, 1);
    expect(depreciationFor(prior, 2027, 1)).toBe(66.66); // month 11 of 36 (cents spread evenly)
    const jan = computeMonth({ year: 2027, month: 1, ...DEFAULT_INPUT }, undefined, 0, undefined, prior);
    expect(jan.depreciation).toBe(66.66);
    expect(jan.isBase).toBe(round2(computeMonth({ year: 2027, month: 1, ...DEFAULT_INPUT }).isBase - 66.66));
    expect(priorAssetsFor(rows, 2026, 3)).toEqual([]);
  });
});

describe("TVA credit month", () => {
  it("does not count the credit as cash coming back", () => {
    const r = computeMonth(
      { year: 2026, month: 7, revenue: 0, revenueBasis: "TTC", expenses: 27.6, expensesBasis: "TTC", netRemuneration: 0 },
      DEFAULT_SETTINGS,
    );
    expect(r.tvaPocket).toBe(-4.6);
    expect(r.totalPockets).toBe(round2(r.urssafPocket + r.isCfePocket));
    expect(r.spendable).toBe(round2(-27.6 - r.totalPockets));
  });
});

describe("other cash movements", () => {
  it("count in spendable but not in the profit or pockets", () => {
    const base = {
      year: 2026,
      month: 8,
      revenue: 1000,
      revenueBasis: "TTC",
      expenses: 0,
      expensesBasis: "TTC",
      netRemuneration: 0,
    } as const;
    const a = computeMonth(base, DEFAULT_SETTINGS);
    const b = computeMonth({ ...base, otherIn: 50, otherOut: 149 }, DEFAULT_SETTINGS);
    expect(b.isBase).toBe(a.isBase);
    expect(b.totalPockets).toBe(a.totalPockets);
    expect(b.otherNet).toBe(-99);
    expect(b.spendable).toBe(round2(a.spendable - 99));
  });
});

describe("skipped URSSAF month", () => {
  const base = {
    year: 2026,
    month: 10,
    revenue: 5000,
    revenueBasis: "TTC",
    expenses: 0,
    expensesBasis: "TTC",
    netRemuneration: 1000,
  } as const;
  it("sets nothing aside but still deducts the contributions on the pay", () => {
    const a = computeMonth(base, DEFAULT_SETTINGS);
    const b = computeMonth({ ...base, skipUrssaf: true }, DEFAULT_SETTINGS);
    expect(b.urssafPocket).toBe(0);
    expect(b.urssafSkipped).toBe(a.urssafPocket);
    expect(b.isBase).toBe(round2(a.isBase + a.urssafFloorTopUp));
    expect(b.spendable).toBeGreaterThan(a.spendable);
  });
  it("lets the minimum floor catch up the next month", () => {
    const settings = { ...DEFAULT_SETTINGS, urssafMinAnnual: 1200 };
    const zeroPay = { ...base, netRemuneration: 0 };
    const skipped = computeMonth({ ...zeroPay, month: 1, skipUrssaf: true }, settings);
    const next = computeMonth({ ...zeroPay, month: 2 }, settings, 0, { saved: skipped.urssafPocket, months: 1 });
    expect(next.urssafPocket).toBe(200);
  });
});

describe("dividends received", () => {
  const base = {
    year: 2026,
    month: 6,
    revenue: 0,
    revenueBasis: "TTC",
    expenses: 0,
    expensesBasis: "TTC",
    netRemuneration: 0,
  } as const;
  const noCfe = { ...DEFAULT_SETTINGS, cfeExempt: true, urssafMinAnnual: 0 };

  it("carry no TVA and count fully in the IS base without mère-fille", () => {
    const r = computeMonth({ ...base, dividendsIn: 10_000 }, noCfe);
    expect(r.tvaPocket).toBe(0);
    expect(r.isBase).toBe(10_000);
    expect(r.dividendsTaxed).toBe(10_000);
    expect(r.isAmount).toBe(1_500);
    expect(r.spendable).toBe(8_500);
  });

  it("only tax the quote-part under mère-fille (5%, or 1% in a tax group)", () => {
    const r = computeMonth({ ...base, dividendsIn: 10_000 }, { ...noCfe, motherDaughter: true });
    expect(r.isBase).toBe(500);
    expect(r.isAmount).toBe(75);
    expect(r.spendable).toBe(9_925);
    const g = computeMonth({ ...base, dividendsIn: 10_000 }, { ...noCfe, motherDaughter: true, motherDaughterRate: 0.01 });
    expect(g.isBase).toBe(100);
  });

  it("leave the regime out at IR, and loans and capital out of the profit", () => {
    const ir = computeMonth({ ...base, dividendsIn: 1_000 }, { ...noCfe, taxRegime: "IR", motherDaughter: true });
    expect(ir.dividendsTaxed).toBe(1_000);
    const r = computeMonth({ ...base, loanIn: 20_000, capitalIn: 1_000 }, noCfe);
    expect(r.isBase).toBe(0);
    expect(r.spendable).toBe(21_000);
  });
});

describe("imposed URSSAF échéancier (quarterly)", () => {
  // A 2027 schedule: 3,600 € on 5 Feb, May, Aug and 3,720 € on 5 Nov; pay 1,000 € net at 45%.
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    urssafSchedule: "quarterly",
    urssafImposed: {
      year: 2027,
      debits: [
        { month: 2, amount: 3_600 },
        { month: 5, amount: 3_600 },
        { month: 8, amount: 3_600 },
        { month: 11, amount: 3_720 },
      ],
    },
  };
  const month = (year: number, m: number, skip = false): MonthInput => ({
    ...base,
    year,
    month: m,
    netRemuneration: 1_000,
    skipUrssaf: skip,
  });
  /** Saves months in order, each computed after the earlier ones. */
  function run(months: MonthInput[], s = settings, earlier: EarlierMonth[] = []) {
    const out: (EarlierMonth & { r: ReturnType<typeof computeMonth> })[] = [...earlier] as never;
    for (const input of months) {
      const r = computeMonthAfter(input, s, out);
      out.push({ year: input.year, month: input.month, isBase: r.isBase, urssafPocket: r.urssafPocket, urssafImposed: r.urssafImposed, r });
    }
    return out;
  }

  it("funds each quarterly debit over the three months before it", () => {
    expect(imposedTarget(settings.urssafImposed, 2026, 10)).toBeNull();
    expect(imposedTarget(settings.urssafImposed, 2026, 11)?.targetCents).toBe(120_000);
    expect(imposedTarget(settings.urssafImposed, 2027, 1)?.targetCents).toBe(360_000);
    expect(imposedTarget(settings.urssafImposed, 2027, 1)?.next).toEqual({ year: 2027, month: 2, amount: 3_600 });
    expect(imposedTarget(settings.urssafImposed, 2027, 10)?.targetCents).toBe(1_452_000);
    expect(imposedTarget(settings.urssafImposed, 2027, 12)?.next).toBeNull();
    expect(imposedTarget(settings.urssafImposed, 2028, 1)).toBeNull();
    expect(imposedShareCents(settings.urssafImposed, 2027, 9)).toBe(124_000);
  });

  it("raises the pocket to the échéancier, catching up a month saved before it was set", () => {
    const nov = run([month(2026, 11)], DEFAULT_SETTINGS);
    expect(nov[0].urssafPocket).toBe(450);
    const rows = run([month(2026, 12), month(2027, 1), month(2027, 2)], settings, nov);
    // November saved only 450 €: the 3,150 € still missing for February is spread over December and January.
    expect(rows.map((r) => r.urssafPocket)).toEqual([450, 1_575, 1_575, 1_200]);
    const dec = rows[1].r;
    expect(dec.urssafImposed).toMatchObject({ target: 3_600, saved: 450, monthsLeft: 2, topUp: 1_125 });
    // The advance is not a cost: the IS base only deducts the contributions owed on the pay.
    expect(dec.urssafOwed).toBe(450);
    expect(dec.isBase).toBe(computeMonth(month(2026, 12)).isBase + 0);
  });

  it("catches up a skipped month inside the quarter, and the pay reserve wins when it is higher", () => {
    const rows = run(
      [month(2027, 2), month(2027, 3, true), month(2027, 4)],
      settings,
      run([month(2026, 11), month(2026, 12), month(2027, 1)]),
    );
    expect(rows.slice(3).map((r) => r.urssafPocket)).toEqual([1_200, 0, 2_400]);
    expect(rows[4].r.urssafSkipped).toBe(1_200);
    const high = computeMonthAfter({ ...month(2027, 5), netRemuneration: 5_000 }, settings, rows);
    expect(high.urssafPocket).toBe(2_250);
    expect(high.urssafImposed?.topUp).toBe(0);
  });

  it("sums to the whole échéancier by October, then goes back to the pay reserve", () => {
    const months = [month(2026, 11), month(2026, 12), ...Array.from({ length: 12 }, (_, i) => month(2027, i + 1))];
    const rows = run(months);
    const toOct = rows.filter((r) => r.year === 2026 || r.month <= 10).reduce((s, r) => s + r.urssafPocket, 0);
    expect(round2(toOct)).toBe(14_520);
    expect(rows.slice(-2).map((r) => r.urssafPocket)).toEqual([450, 450]);
    expect(computeMonthAfter(month(2028, 1), settings, rows).urssafImposed).toBeNull();
  });

  it("leaves the minimum floor computed on the contributions, not the advance", () => {
    const rows = run([month(2026, 11), month(2026, 12), { ...month(2027, 1), netRemuneration: 0 }]);
    expect(priorUrssafFor(rows, 2027, 2).saved).toBe(round2(URSSAF_MIN_ANNUAL_2026 / 12));
  });

  it("does nothing for an assimilé salarié", () => {
    const sas = { ...settings, legalForm: "SAS" as const };
    expect(computeMonth(month(2027, 1), sas).urssafImposed).toBeNull();
  });
});

describe("URSSAF debts", () => {
  const month = (year: number, m: number, skip = false): MonthInput => ({
    ...base,
    year,
    month: m,
    netRemuneration: 1_000,
    skipUrssaf: skip,
  });
  const withDebt = (debts: Settings["urssafDebts"], extra: Partial<Settings> = {}): Settings => ({
    ...DEFAULT_SETTINGS,
    urssafDebts: debts,
    ...extra,
  });
  function run(months: MonthInput[], s: Settings, earlier: EarlierMonth[] = []) {
    const out: (EarlierMonth & { r: ReturnType<typeof computeMonth> })[] = [...earlier] as never;
    for (const input of months) {
      const r = computeMonthAfter(input, s, out);
      out.push({ ...input, isBase: r.isBase, urssafPocket: r.urssafPocket, urssafImposed: r.urssafImposed, urssafDebt: r.urssafDebt, r });
    }
    return out;
  }

  it("saves a debt evenly over the months before it is due, on top of the pay reserve", () => {
    const s = withDebt([{ label: "Retard", amount: 1_470, due: "2027-03-05", saveMonths: 3 }]);
    const rows = run([month(2026, 11), month(2026, 12), month(2027, 1), month(2027, 2), month(2027, 3), month(2027, 4)], s);
    expect(rows.map((r) => r.urssafPocket)).toEqual([450, 940, 940, 940, 450, 450]);
    expect(rows[1].r.urssafDebt).toMatchObject({ target: 1_470, saved: 0, monthsLeft: 3, part: 490 });
    expect(rows[1].r.urssafDebt?.next).toEqual({ label: "Retard", amount: 1_470, due: "2027-03-05" });
    // Not a cost: the IS base and the contributions owed ignore it.
    expect(rows[1].r.urssafOwed).toBe(450);
    expect(rows[1].r.isBase).toBe(computeMonth(month(2026, 12)).isBase);
  });

  it("asks for a debt already due in full, and catches up a skipped month", () => {
    const late = run([month(2026, 12)], withDebt([{ label: "", amount: 1_470, due: "2026-12-05", saveMonths: 3 }]));
    expect(late[0].urssafPocket).toBe(1_920);
    const s = withDebt([{ label: "", amount: 1_500, due: "2027-04-05", saveMonths: 3 }]);
    const rows = run([month(2027, 1), month(2027, 2, true), month(2027, 3)], s);
    expect(rows.map((r) => r.urssafPocket)).toEqual([950, 0, 1_450]);
    expect(rows[1].r.urssafSkipped).toBe(950);
  });

  it("December: a debt due this month in full, plus February's debit over December and January", () => {
    const s = withDebt([{ label: "", amount: 1_500, due: "2026-12-05", saveMonths: 1 }], {
      urssafImposed: { year: 2027, debits: [2, 5, 8, 11].map((m) => ({ month: m, amount: m === 11 ? 3_720 : 3_600 })) },
    });
    const nov = run([month(2026, 11)], DEFAULT_SETTINGS);
    const dec = computeMonthAfter(month(2026, 12), s, nov);
    expect(dec.urssafPocket).toBe(1_500 + (3_600 - 450) / 2);
  });

  it("starts saving from the chosen month: February split over December and January, November left out", () => {
    const s = withDebt([{ label: "", amount: 1_500, due: "2026-12-05", saveMonths: 1 }], {
      urssafImposed: { year: 2027, from: "2026-12", debits: [2, 5, 8, 11].map((m) => ({ month: m, amount: m === 11 ? 3_720 : 3_600 })) },
    });
    const nov = run([month(2026, 11)], DEFAULT_SETTINGS);
    const rows = run([month(2026, 12), month(2027, 1), month(2027, 2)], s, nov);
    expect(rows.map((r) => r.urssafPocket)).toEqual([450, 1_500 + 1_800, 1_800, 1_200]);
    expect(imposedTarget(s.urssafImposed, 2026, 11)).toBeNull();
  });

  it("lissage: the December debt and February's debit as one even amount in December and January", () => {
    const s = withDebt([{ label: "", amount: 1_500, due: "2026-12-05", saveMonths: 1 }], {
      urssafSmooth: true,
      urssafImposed: { year: 2027, from: "2026-12", debits: [2, 5, 8, 11].map((m) => ({ month: m, amount: m === 11 ? 3_720 : 3_600 })) },
    });
    const nov = run([month(2026, 11)], DEFAULT_SETTINGS);
    const rows = run([month(2026, 12), month(2027, 1), month(2027, 2)], s, nov);
    expect(rows.slice(1).map((r) => r.urssafPocket)).toEqual([2_550, 2_550, 1_200]);
    expect(rows[1].r.urssafDebt).toMatchObject({ part: 1_500 });
    expect(rows[1].r.urssafImposed).toMatchObject({ topUp: 600 });
  });

  it("lissage never leaves a debt short on its due date", () => {
    // A big debt due next month and a small debit in three months: the debt's checkpoint wins.
    const s = withDebt([{ label: "", amount: 3_000, due: "2027-01-05", saveMonths: 1 }], {
      urssafSmooth: true,
      urssafImposed: { year: 2027, from: "2026-12", debits: [{ month: 3, amount: 600 }] },
    });
    const rows = run([month(2026, 12), month(2027, 1), month(2027, 2)], s);
    expect(rows[0].r.urssafDebt?.part).toBe(3_000);
    expect(rows.map((r) => r.urssafPocket)).toEqual([3_450, 450, 450]);
  });

  it("adds to the imposed échéancier without the échéancier counting it", () => {
    const s = withDebt([{ label: "", amount: 1_470, due: "2027-01-05", saveMonths: 1 }], {
      urssafImposed: { year: 2027, debits: [2, 5, 8, 11].map((m) => ({ month: m, amount: m === 11 ? 3_720 : 3_600 })) },
    });
    const rows = run([month(2026, 11), month(2026, 12), month(2027, 1)], s);
    expect(rows.map((r) => r.urssafPocket)).toEqual([1_200, 2_670, 1_200]);
    expect(priorUrssafFor(rows, 2026, 13).saved).toBe(900);
  });
});

describe("skipping a month's IS", () => {
  // Case: long first exercise closing 31 December 2027, IS skipped in December 2026.
  const settings = { ...DEFAULT_SETTINGS, cfeExempt: true, urssafMinAnnual: 0, firstExerciseEnd: 2027 };
  const month = (year: number, m: number, skipIs = false): MonthInput => ({
    year,
    month: m,
    revenue: 10_000,
    revenueBasis: "HT",
    expenses: 0,
    expensesBasis: "HT",
    netRemuneration: 2_000,
    skipIs,
  });
  function run(months: MonthInput[], s: typeof settings = settings) {
    const out: (EarlierMonth & { r: ReturnType<typeof computeMonth> })[] = [];
    for (const input of months) {
      const r = computeMonthAfter(input, s, out);
      out.push({
        year: input.year,
        month: input.month,
        isBase: r.isBase,
        urssafPocket: r.urssafPocket,
        isSkipped: r.isSkipped,
        isCatchUp: r.isCatchUp,
        r,
      });
    }
    return out.map((o) => o.r);
  }

  it("sets no IS aside but keeps the IS base, the CFE and the TVA", () => {
    const s = { ...settings, cfeExempt: false };
    const [a] = run([month(2026, 12)], s);
    const [b] = run([month(2026, 12, true)], s);
    expect(b.isBase).toBe(a.isBase);
    expect(b.isAmount).toBe(a.isAmount);
    expect(b.isCfePocket).toBe(a.cfeProvision);
    expect(b.isSkipped).toBe(a.isAmount);
    expect(b.tvaPocket).toBe(a.tvaPocket);
    expect(b.spendable).toBe(round2(a.spendable + a.isAmount));
    expect(b.isBacklog).toEqual({ left: a.isAmount, until: { year: 2027, month: 12 } });
  });

  it("catches up evenly over the rest of the long first exercise", () => {
    const months = [month(2026, 12, true), ...Array.from({ length: 12 }, (_, i) => month(2027, i + 1))];
    const r = run(months);
    const skipped = r[0].isSkipped;
    expect(skipped).toBeGreaterThan(0);
    const catchUps = r.slice(1).map((x) => x.isCatchUp);
    expect(catchUps.every((c) => Math.abs(c - skipped / 12) < 0.02)).toBe(true);
    expect(round2(catchUps.reduce((s, c) => s + c, 0))).toBe(skipped);
    expect(r[1].isCfePocket).toBe(round2(r[1].isAmount + r[1].isCatchUp));
    expect(r[12].isBacklog).toBeNull();
    expect(r[6].isBacklog?.left).toBe(round2(skipped - catchUps.slice(0, 6).reduce((s, c) => s + c, 0)));
  });

  it("rolls a second skipped month's share over and catches up the rest by the end", () => {
    const months = [
      month(2026, 12, true),
      month(2027, 1),
      month(2027, 2, true),
      ...Array.from({ length: 10 }, (_, i) => month(2027, i + 3)),
    ];
    const r = run(months);
    expect(r[2].isCatchUp).toBe(0);
    const owed = round2(r[0].isSkipped + r[2].isSkipped);
    expect(round2(r.reduce((s, x) => s + x.isCatchUp, 0))).toBe(owed);
    expect(r[r.length - 1].isBacklog).toBeNull();
  });

  it("catches up a skipped last month of an exercise by April, before the 15 May balance", () => {
    const s = { ...settings, firstExerciseEnd: 0 };
    const r = run([month(2027, 12, true), month(2028, 1), month(2028, 2), month(2028, 3), month(2028, 4), month(2028, 5)], s);
    expect(r[0].isBacklog?.until).toEqual({ year: 2028, month: 4 });
    expect(round2(r.slice(1, 5).reduce((sum, x) => sum + x.isCatchUp, 0))).toBe(r[0].isSkipped);
    expect(r[5].isCatchUp).toBe(0);
  });
});
