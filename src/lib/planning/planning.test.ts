import { describe, expect, it } from "vitest";
import { PFU_SOCIAL, allowanceSplit, payCurve, payMix, simulatePay } from "./pay";
import {
  SHARE_PRESETS,
  mainBalance,
  mainBalanceAtStart,
  pocketGroups,
  sharePreset,
  sumBalances,
  guessPocketAccounts,
  lastSaved,
  pocketBalances,
  pocketGap,
  reconciledOpening,
  checkRows,
  simulateMonth,
  type CheckRow,
  type PlanRow,
} from "./balances";
import { deadlines, unsavedMonths, nextWorkday, secondWorkdayAfterMay1 } from "./deadlines";
import { projectAnyYear, projectFirstExercise, projectYear, type PlanEntry } from "./projection";
import { cashCarry, cashOpeningFor } from "./balances";
import { DEFAULT_SETTINGS } from "../pockets";
import { effectiveSchedule } from "../legal-forms";

const row = (year: number, month: number, p: Partial<PlanRow> = {}): PlanRow => ({
  year,
  month,
  tvaPocket: 1600,
  urssafPocket: 1575,
  isCfePocket: 538.75,
  urssafDebitPaid: 0,
  tvaPaid: 0,
  isCfePaid: 0,
  ...p,
});

describe("pocketBalances", () => {
  it("adds the opening and the transfers, minus what was paid", () => {
    const rows = [row(2026, 10), row(2026, 11, { tvaPaid: 3000, urssafDebitPaid: 900, isCfePaid: 100 })];
    const b = pocketBalances(rows, { tva: 200, urssaf: 0, isCfe: -50 });
    expect(b.tva).toEqual({ opening: 200, provisioned: 3200, paid: 3000, expected: 400 });
    expect(b.urssaf.expected).toBe(2250);
    expect(b.isCfe.expected).toBeCloseTo(927.5, 2);
  });

  it("can stop at a month", () => {
    const rows = [row(2026, 10), row(2026, 11)];
    expect(pocketBalances(rows, { tva: 0, urssaf: 0, isCfe: 0 }, { year: 2026, month: 10 }).tva.expected).toBe(1600);
  });

  it("leaves the pocket alone in a TVA credit month (nothing is transferred, the credit lowers a later return)", () => {
    const b = pocketBalances([row(2026, 1, { tvaPocket: -300 })], { tva: 0, urssaf: 0, isCfe: 0 });
    expect(b.tva.expected).toBe(0);
  });
});

describe("gap and reconcile", () => {
  it("signs the gap from the bank's side", () => {
    expect(pocketGap(1000, 1200.5)).toBe(200.5);
    expect(pocketGap(1000, 900)).toBe(-100);
    expect(pocketGap(1000, null)).toBeNull();
  });

  it("moves the opening so expected equals the real balance", () => {
    const b = pocketBalances([row(2026, 1)], { tva: 100, urssaf: 0, isCfe: 0 }).tva;
    const opening = reconciledOpening(b, 1500);
    expect(pocketBalances([row(2026, 1)], { tva: opening, urssaf: 0, isCfe: 0 }).tva.expected).toBe(1500);
  });

  it("finds the latest saved month", () => {
    expect(lastSaved([row(2025, 12), row(2026, 2), row(2026, 1)])).toEqual({ year: 2026, month: 2 });
    expect(lastSaved([])).toBeNull();
  });
});

describe("projectYear", () => {
  const entry = (month: number, p: Partial<PlanEntry> = {}): PlanEntry => ({
    ...row(2026, month),
    isBase: 3000,
    isAmount: 450,
    cfeProvision: 100,
    netRemuneration: 3500,
    revenue: { ht: 10000 },
    expenses: { ht: 2000 },
    urssafDebitPaid: 1000,
    ...p,
  });

  it("returns null without saved months", () => {
    expect(projectYear([], DEFAULT_SETTINGS, 2026)).toBeNull();
  });

  it("fills the missing months up to December with the average", () => {
    const rows = [entry(3), entry(4, { isBase: 5000, urssafDebitPaid: 1200 })];
    const p = projectYear(rows, DEFAULT_SETTINGS, 2026)!;
    expect(p.savedMonths).toBe(2);
    expect(p.estimatedMonths).toBe(8); // May to December
    expect(p.projected.profit).toBe(40000);
    expect(p.isProjected).toBe(6000);
    expect(p.isToProvision).toBe(5100);
    // debits: 2,200 + 8 × last debit 1,200
    expect(p.projected.urssafDebits).toBe(11800);
    expect(p.projected.urssaf).toBe(15750);
    expect(p.urssafRegularisation).toBe(3950);
    expect(p.netResult).toBe(34000);
  });

  it("taxes profit above the threshold at the normal rate", () => {
    const rows = Array.from({ length: 12 }, (_, i) => entry(i + 1, { isBase: 5000 }));
    const p = projectYear(rows, DEFAULT_SETTINGS, 2026)!;
    expect(p.estimatedMonths).toBe(0);
    expect(p.isProjected).toBe(42500 * 0.15 + 17500 * 0.25);
  });

  it("counts only quarterly debit months when URSSAF debits quarterly", () => {
    const p = projectYear([entry(1)], { ...DEFAULT_SETTINGS, urssafSchedule: "quarterly" }, 2026)!;
    expect(p.projected.urssafDebits).toBe(1000 + 4 * 1000);
  });

  it("estimates a future year from the last three saved months", () => {
    const rows = [entry(9, { isBase: 1000 }), entry(10), entry(11), entry(12, { isBase: 6000 })];
    const p = projectAnyYear(rows, DEFAULT_SETTINGS, 2027)!;
    expect(p.savedMonths).toBe(0);
    expect(p.estimatedMonths).toBe(12);
    expect(p.basisMonths.map((m) => m.month)).toEqual([12, 11, 10]);
    expect(p.projected.profit).toBe(48000); // 12 × (6,000 + 3,000 + 3,000) / 3
    // No échéancier for 2027: debits assumed equal to the contributions, so no regularisation.
    expect(p.assumedDebits).toBe(true);
    expect(p.projected.urssafDebits).toBe(p.projected.urssaf);
    expect(p.urssafRegularisation).toBe(0);
    expect(projectAnyYear(rows, DEFAULT_SETTINGS, 2025)).toBeNull();
  });

  it("uses the invoices expected in an estimated month instead of the average revenue", () => {
    const rows = [entry(10), entry(11), entry(12)];
    const invoices = [{ amountTtc: 24000, dueOn: "2027-03-31", paidOn: null }];
    const p = projectAnyYear(rows, DEFAULT_SETTINGS, 2027, { invoices, today: "2026-12-12" })!;
    expect(p.invoiceMonths).toBe(1);
    // March: 20,000 HT instead of 10,000; the extra 10,000 goes to profit.
    expect(p.projected.revenueHt).toBe(130000);
    expect(p.projected.profit).toBe(46000);
  });

  it("re-estimates pay and contributions from a planned monthly pay", () => {
    const rows = [entry(10, { netRemuneration: 0, urssafPocket: 0 }), entry(11, { netRemuneration: 0, urssafPocket: 0 })];
    const p = projectAnyYear(rows, DEFAULT_SETTINGS, 2027, { payPerMonth: 1000 })!;
    expect(p.payPlanned).toBe(true);
    expect(p.projected.netPay).toBe(12000);
    expect(p.projected.urssaf).toBe(12000 * DEFAULT_SETTINGS.urssafRate);
    // 3,000 a month before pay: minus 1,000 pay and 450 contributions
    expect(p.projected.profit).toBe(36000 - 12000 - 5400);
  });

  it("raises a year with no saved month to the minimum contributions", () => {
    const rows = [entry(11, { netRemuneration: 0, urssafPocket: 0 })];
    const p = projectAnyYear(rows, DEFAULT_SETTINGS, 2027)!;
    expect(p.projected.urssaf).toBe(DEFAULT_SETTINGS.urssafMinAnnual);
  });

  it("projects a long first exercise in one go with a prorated threshold", () => {
    const rows = [entry(11, { isBase: 5000 }), entry(12, { isBase: 5000 })];
    const s = { ...DEFAULT_SETTINGS, firstExerciseEnd: 2027 };
    const p = projectFirstExercise(rows, s)!;
    expect(p.kind).toBe("exercise");
    expect(p.fromYear).toBe(2026);
    expect(p.savedMonths).toBe(2);
    expect(p.estimatedMonths).toBe(12);
    expect(p.projected.profit).toBe(70000);
    // threshold 42,500 × 14 / 12
    const t = (42500 * 14) / 12;
    expect(p.isProjected).toBeCloseTo(t * 0.15 + (70000 - t) * 0.25, 2);
    expect(projectFirstExercise(rows, { ...s, firstExerciseEnd: 0 })).toBeNull();
  });
});

// Calendar-year exercises and the simplified TVA regime up to 2026.
const CLASSIC = { ...DEFAULT_SETTINGS, tvaSimplified: true, tvaFiling: "quarterly" as const, firstExerciseEnd: 0 };

describe("deadlines", () => {
  const entry = (year: number, month: number, p: Partial<PlanEntry> = {}): PlanEntry => ({
    ...row(year, month),
    tvaPocket: 1000,
    urssafPocket: 1500,
    isCfePocket: 600,
    isBase: 4000,
    isAmount: 500,
    cfeProvision: 100,
    netRemuneration: 3500,
    revenue: { ht: 10000 },
    expenses: { ht: 2000 },
    urssafDebitPaid: 1000,
    ...p,
  });
  const year2026 = Array.from({ length: 11 }, (_, i) => entry(2026, i + 1));

  it("moves weekend dates to Monday and finds the CA12 date", () => {
    expect(nextWorkday(2026, 3, 15)).toBe("2026-03-16");
    expect(nextWorkday(2026, 12, 15)).toBe("2026-12-15");
    expect(secondWorkdayAfterMay1(2027)).toBe("2027-05-04");
  });

  it("lists the simplified-regime CA12, then quarterly CA3 from 2027", () => {
    const d = deadlines(year2026, CLASSIC, "2026-12-10");
    const tva = d.filter((x) => x.pocket === "tva");
    // First year: no acompte in December, CA12 for 2026 in May 2027 (12 months incl. December estimated).
    expect(tva.find((x) => x.kind === "tvaAnnual")).toMatchObject({
      kind: "tvaAnnual",
      year: 2026,
      date: "2027-05-04",
      amount: 12000,
      estimate: true,
    });
    const ca3 = tva.filter((x) => x.kind === "tva" && x.year === 2027);
    expect(ca3.map((x) => x.date)).toEqual(["2027-04-15", "2027-07-15", "2027-10-15"]);
    expect(ca3[0].amount).toBe(3000);
  });

  it("uses monthly CA3 when the company is not in the simplified regime", () => {
    const d = deadlines(year2026, { ...CLASSIC, tvaSimplified: false, tvaFiling: "monthly", tvaDueDay: 19 }, "2026-12-10");
    const first = d.find((x) => x.kind === "tva")!;
    expect(first).toMatchObject({ kind: "tva", year: 2026, months: [11], date: "2026-12-21", amount: 1000, estimate: false });
    // January to October were due before today and nothing was paid.
    expect(d.find((x) => x.kind === "tvaOverdue")).toMatchObject({ date: "2026-12-10", amount: 10000 });
  });

  it("plans IS acomptes from last year's IS above 3,000 € and the balance in May", () => {
    const d = deadlines(year2026, CLASSIC, "2026-12-10");
    // 2026 profit 48,000 → IS 6,375 + 1,375 = 7,750 → acomptes 1,937.50 in 2027.
    const ac = d.filter((x) => x.kind === "isAcompte");
    expect(ac.map((x) => [x.date, x.amount])).toEqual([
      ["2027-03-15", 1937.5],
      ["2027-06-15", 1937.5],
      ["2027-09-15", 1937.5],
    ]);
    // No acomptes in 2026 (first year): the 2026 balance is the whole IS.
    expect(d.find((x) => x.kind === "isSolde")).toMatchObject({ year: 2026, date: "2027-05-17", amount: 7750 });
  });

  it("repeats the last URSSAF debit and plans the regularisation", () => {
    const d = deadlines(year2026, CLASSIC, "2026-12-10");
    const debits = d.filter((x) => x.kind === "urssafDebit");
    expect(debits[0]).toMatchObject({ date: "2027-01-05", amount: 1000 });
    expect(debits).toHaveLength(12);
    // 2026: contributions 18,000 - debits 12,000.
    expect(d.find((x) => x.kind === "urssafReg")).toMatchObject({ year: 2026, amount: 6000, approxDate: true });
  });

  it("takes the imposed échéancier's quarterly debits and estimates the refund from the real contributions", () => {
    const imposed = {
      ...CLASSIC,
      urssafSchedule: "quarterly" as const,
      urssafImposed: { year: 2027, debits: [2, 5, 8, 11].map((month) => ({ month, amount: month === 11 ? 3720 : 3600 })) },
    };
    const d = deadlines(year2026, imposed, "2026-12-10", 13);
    const debits = d.filter((x) => x.kind === "urssafDebit" && x.year === 2027);
    expect(debits.map((x) => [x.date, x.amount, x.estimate])).toEqual([
      ["2027-02-05", 3600, false],
      ["2027-05-05", 3600, false],
      ["2027-08-05", 3600, false],
      ["2027-11-05", 3720, false],
    ]);
    // A 2027 with 450 € of contributions a month and the four debits paid: 9,120 € comes back in 2028.
    const y2027 = Array.from({ length: 12 }, (_, i) =>
      entry(2027, i + 1, { urssafPocket: 1240, urssafOwed: 450, urssafDebitPaid: [2, 5, 8].includes(i + 1) ? 3600 : i === 10 ? 3720 : 0 }),
    );
    expect(projectYear(y2027, imposed, 2027)?.urssafRegularisation).toBe(-9120);
  });

  it("lists an URSSAF debt on its due date, or today once overdue", () => {
    const s = { ...CLASSIC, urssafDebts: [{ label: "Retard 2026", amount: 1470, due: "2027-01-05", saveMonths: 2 }] };
    expect(deadlines(year2026, s, "2026-12-10").find((x) => x.kind === "urssafDebt")).toMatchObject({
      date: "2027-01-05",
      amount: 1470,
      label: "Retard 2026",
      estimate: false,
    });
    expect(deadlines(year2026, s, "2027-01-20").find((x) => x.kind === "urssafDebt")).toMatchObject({ date: "2027-01-20" });
  });

  it("tracks the pocket balance and flags a shortfall", () => {
    const d = deadlines(year2026, CLASSIC, "2026-12-10");
    const cfe = d.find((x) => x.kind === "cfe" && x.year === 2026)!;
    // IS/CFE pocket after 11 months: 6,600 (nothing paid yet).
    expect(cfe).toMatchObject({ date: "2026-12-15", amount: 1200, balanceBefore: 6600, short: false });
    const poor = deadlines(
      year2026.map((e) => ({ ...e, isCfePaid: 600 })),
      CLASSIC,
      "2026-12-10",
    );
    expect(poor.find((x) => x.kind === "cfe")).toMatchObject({ balanceBefore: 0, short: true });
  });
});

describe("deadlines: TVA already paid", () => {
  it("takes TVA recorded during the year off the CA12 balance", () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({
      ...row(2026, i + 1, { tvaPocket: 1000, tvaPaid: i + 1 === 7 ? 2500 : 0 }),
      isBase: 0,
      isAmount: 0,
      cfeProvision: 0,
      netRemuneration: 0,
      revenue: { ht: 0 },
      expenses: { ht: 0 },
    }));
    const ca12 = deadlines(rows, CLASSIC, "2026-12-10").find((x) => x.kind === "tvaAnnual")!;
    expect(ca12.amount).toBe(12000 - 2500);
    expect(ca12.short).toBe(false);
  });
});

describe("pay vs dividends", () => {
  const input = { budget: 10000, profit: 40000, dividendsPaid: 0, cca: 0 };

  it("all pay: contributions at the URSSAF rate, income tax on 90% of the net", () => {
    const m = payMix(10000, input, CLASSIC);
    expect(m.netPay).toBe(6896.55);
    expect(m.incomeTax).toBe(1862.07);
    expect(m.extraIs).toBe(0);
    expect(m.inHand).toBe(5034.48);
  });

  it("all dividends: extra IS, then PFU, TNS contributions above 10% of capital + CCA", () => {
    const m = payMix(0, input, CLASSIC);
    expect(m.extraIs).toBe(1500);
    expect(m.dividends).toBe(8500);
    expect(m.contributions).toBe(3780); // (8,500 - 100) × 45%
    expect(m.socialLevies).toBe(18.6);
    expect(m.incomeTax).toBe(1088);
    expect(m.inHand).toBe(3613.4);
  });

  it("finds a better mix when the CCA raises the allowance", () => {
    const r = simulatePay({ ...input, cca: 50000 }, CLASSIC);
    expect(r.best.inHand).toBeGreaterThanOrEqual(Math.max(r.allPay.inHand, r.allDividends.inHand));
    expect(r.best.salaryCost).toBeGreaterThan(0);
    expect(r.best.salaryCost).toBeLessThan(10000);
  });
});

describe("deadlines: monthly CA3 and a first exercise closing in 2027", () => {
  const settings = { ...DEFAULT_SETTINGS, firstExerciseEnd: 2027 };
  const entry = (month: number, p: Partial<PlanEntry> = {}): PlanEntry => ({
    ...row(2026, month),
    tvaPocket: 1000,
    urssafPocket: 1500,
    isCfePocket: 600,
    isBase: 4000,
    isAmount: 500,
    cfeProvision: 100,
    netRemuneration: 3500,
    revenue: { ht: 10000 },
    expenses: { ht: 2000 },
    urssafDebitPaid: 1000,
    ...p,
  });
  const rows = [3, 4, 5, 6, 7, 8, 9, 10, 11].map((m) => entry(m));
  const d = deadlines(rows, settings, "2026-12-10");

  it("groups the unpaid past TVA months as overdue, minus what was paid", () => {
    expect(d.find((x) => x.kind === "tvaOverdue")).toMatchObject({ amount: 8000 }); // March to October
    const paid = deadlines(
      rows.map((e) => (e.month === 11 ? { ...e, tvaPaid: 3000 } : e)),
      settings,
      "2026-12-10",
    );
    expect(paid.find((x) => x.kind === "tvaOverdue")).toMatchObject({ amount: 5000 });
  });

  it("has no IS acompte nor 2026 balance during the first exercise, and no CFE in 2026", () => {
    expect(d.filter((x) => x.kind === "isAcompte" || x.kind === "isSolde")).toEqual([]);
    expect(d.filter((x) => x.kind === "cfe" && x.year === 2026)).toEqual([]);
    const longer = deadlines(rows, settings, "2026-12-10", 13);
    expect(longer.find((x) => x.kind === "cfe" && x.year === 2027)).toMatchObject({ date: "2027-12-15" });
  });

  it("pays the first exercise's IS in May 2028 with a prorated threshold", () => {
    const later = deadlines(rows, settings, "2027-06-01", 12);
    const is = later.find((x) => x.kind === "isSolde")!;
    // 22 months (March 2026 to December 2027), profit 40,000 (2026, December estimated) + 48,000 (2027) = 88,000;
    // threshold 42,500 × 22/12 = 77,916.67 → 11,687.50 + 10,083.33 × 25%.
    expect(is).toMatchObject({ date: "2028-05-15", year: 2027, months: [2026] });
    expect(is.amount).toBeCloseTo(77916.67 * 0.15 + 10083.33 * 0.25, 0);
  });
});

describe("unsavedMonths", () => {
  it("lists finished months since the first saved one that are not saved", () => {
    const rows = [row(2026, 9), row(2026, 11)];
    expect(unsavedMonths(rows, "2026-12-10")).toEqual([{ year: 2026, month: 10 }]);
    expect(unsavedMonths(rows, "2027-01-02")).toEqual([
      { year: 2026, month: 10 },
      { year: 2026, month: 12 },
    ]);
    expect(unsavedMonths([], "2026-12-10")).toEqual([]);
  });

  it("starts at the business start when it is set", () => {
    const rows = [row(2026, 9), row(2026, 11)];
    expect(unsavedMonths(rows, "2026-12-10", "2026-08")).toEqual([
      { year: 2026, month: 8 },
      { year: 2026, month: 10 },
    ]);
    expect(unsavedMonths(rows, "2026-12-10", "2026-10")).toEqual([{ year: 2026, month: 10 }]);
    expect(unsavedMonths(rows, "2026-12-10", "2026-08-17")).toEqual([
      { year: 2026, month: 8 },
      { year: 2026, month: 10 },
    ]);
  });
});

describe("guessPocketAccounts", () => {
  const accounts = [
    { id: "main", name: "Compte principal" },
    { id: "a", name: "TVA" },
    { id: "b", name: "URSSAF" },
    { id: "c", name: "IS & CFE" },
  ];
  it("links unlinked pockets to the sub-account with the matching name", () => {
    expect(guessPocketAccounts(accounts, { tva: "", urssaf: "", isCfe: "" })).toEqual({ tva: "a", urssaf: "b", isCfe: "c" });
  });
  it("keeps existing links and returns null when nothing changes", () => {
    expect(guessPocketAccounts(accounts, { tva: "main", urssaf: "b", isCfe: "c" })).toBeNull();
    expect(guessPocketAccounts(accounts, { tva: "gone", urssaf: "b", isCfe: "c" })).toEqual({ tva: "a", urssaf: "b", isCfe: "c" });
  });
});

describe("pay vs dividends: splits", () => {
  const input = { budget: 24000, profit: 24000, dividendsPaid: 0, cca: 36181.24 };
  const s100 = { ...DEFAULT_SETTINGS, capitalSocial: 100 };

  it("all pay wins at a 0% TMI: €1 of pay keeps 1/1.45 = 0.69, a dividend 0.85 × 0.686 = 0.58", () => {
    const r = simulatePay(input, { ...s100, tmi: 0 });
    expect(r.best.salaryCost).toBe(24000);
  });

  it("at a 30% TMI, dividends up to the 10% allowance beat pay, and the best mix sits at that point", () => {
    const r = simulatePay(input, { ...s100, tmi: 0.3 });
    expect(r.allowancePoint).not.toBeNull();
    expect(r.allowancePoint!.dividends).toBeCloseTo(3628.12, 1);
    expect(r.best.inHand).toBeGreaterThan(r.allPay.inHand);
    expect(Math.abs(r.best.salaryCost - r.allowancePoint!.salaryCost)).toBeLessThan(30);
  });

  it("draws the curve from all dividends to all pay", () => {
    const c = payCurve(input, s100, 4);
    expect(c.map((x) => x.share)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(c[4].inHand).toBe(payMix(24000, input, s100).inHand);
  });
});

describe("legal structures", () => {
  const entry = (month: number, urssafPocket: number) =>
    ({
      year: 2026,
      month,
      tvaPocket: 0,
      urssafPocket,
      isCfePocket: 0,
      isBase: 1000,
      isAmount: 150,
      cfeProvision: 0,
      urssafDebitPaid: 0,
      revenue: { ht: 5000 },
      expenses: { ht: 1000 },
      netRemuneration: 1000,
      spendable: 0,
    }) as unknown as Parameters<typeof deadlines>[0][number];

  it("pays SAS contributions with the DSN on the 15th, without regularisation", () => {
    const s = { ...DEFAULT_SETTINGS, legalForm: "SAS" as const, urssafSchedule: "dsn15" as const };
    const list = deadlines([entry(10, 800), entry(11, 900)], s, "2026-12-01").filter((d) => d.pocket === "urssaf");
    expect(list[0]).toMatchObject({ date: "2026-12-15", kind: "urssafDsn", months: [11], amount: 900 });
    expect(list.some((d) => d.kind === "urssafReg" || d.kind === "urssafDebit")).toBe(false);
    const q = deadlines([entry(10, 800), entry(11, 900), entry(12, 900)], { ...s, urssafSchedule: "dsnQuarterly" }, "2026-12-20").filter(
      (d) => d.pocket === "urssaf",
    );
    expect(q[0]).toMatchObject({ date: "2027-01-15", months: [10, 11, 12], amount: 2600 });
  });

  it("falls back to a schedule that fits the structure", () => {
    expect(effectiveSchedule("SAS", "monthly5")).toBe("dsn15");
    expect(effectiveSchedule("SARL", "dsn15")).toBe("monthly5");
    expect(effectiveSchedule("SARL", "quarterly")).toBe("quarterly");
  });

  it("taxes SAS dividends at the flat tax only", () => {
    const input = { budget: 10_000, profit: 30_000, dividendsPaid: 0, cca: 0 };
    const sarl = payMix(0, input, { ...DEFAULT_SETTINGS, capitalSocial: 1_000 });
    const sas = payMix(0, input, { ...DEFAULT_SETTINGS, capitalSocial: 1_000, legalForm: "SAS", urssafRate: 0.8 });
    expect(sas.contributions).toBe(0);
    expect(sas.socialLevies).toBeCloseTo(sas.dividends * PFU_SOCIAL, 1);
    expect(sarl.contributions).toBeGreaterThan(0);
    expect(sas.inHand).toBeGreaterThan(sarl.inHand);
    expect(allowanceSplit(input, { ...DEFAULT_SETTINGS, legalForm: "SASU" })).toBeNull();
  });
});

describe("IR taxation in the calendar", () => {
  it("has no IS acomptes or balance, and one income tax line per year", () => {
    const entries = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((m) => ({
      ...row(2026, m),
      isBase: 5000,
      isAmount: 1500,
      cfeProvision: 0,
      netRemuneration: 0,
      revenue: { ht: 8000 },
      expenses: { ht: 1000 },
    })) as unknown as Parameters<typeof deadlines>[0];
    const s = { ...DEFAULT_SETTINGS, legalForm: "EURL" as const, taxRegime: "IR" as const, tmi: 0.3, firstExerciseEnd: 0, cfeExempt: true };
    const list = deadlines(entries, s, "2026-12-01", 12);
    expect(list.some((d) => d.kind === "isAcompte" || d.kind === "isSolde")).toBe(false);
    const ir = list.filter((d) => d.kind === "irSolde");
    expect(ir).toHaveLength(1);
    expect(ir[0]).toMatchObject({ date: "2027-09-25", year: 2026, amount: 18_000, approxDate: true }); // 60,000 × 30%
  });
});

describe("shared sub-accounts and the main account", () => {
  it("groups pockets by the sub-account that holds them", () => {
    expect(pocketGroups(undefined).map((g) => g.members)).toEqual([["tva"], ["urssaf"], ["isCfe"]]);
    expect(pocketGroups(SHARE_PRESETS.tvaIsCfe)).toEqual([
      { holder: "tva", members: ["tva", "isCfe"] },
      { holder: "urssaf", members: ["urssaf"] },
    ]);
    expect(sharePreset({ tva: "isCfe", urssaf: "urssaf", isCfe: "isCfe" })).toBe("tvaIsCfe");
    expect(sharePreset(SHARE_PRESETS.all)).toBe("all");
    // A chain (urssaf -> tva -> isCfe) is not followed: urssaf keeps its own.
    expect(pocketGroups({ tva: "isCfe", urssaf: "tva", isCfe: "isCfe" }).map((g) => g.members)).toEqual([["tva", "isCfe"], ["urssaf"]]);
    const b = pocketBalances([row(2026, 1)], { tva: 100, urssaf: 0, isCfe: 50 });
    expect(sumBalances([b.tva, b.isCfe])).toEqual({ opening: 150, provisioned: 2138.75, paid: 0, expected: 2288.75 });
  });

  it("adds the spendable cash of the saved months from the opening month on", () => {
    const rows = [
      { year: 2026, month: 9, spendable: 500 },
      { year: 2026, month: 10, spendable: 1000 },
      { year: 2026, month: 11, spendable: -200 },
    ];
    expect(mainBalance(rows, { amount: 0, month: "" })).toBeNull();
    expect(mainBalance(rows, { amount: 3000, month: "2026-10" })).toEqual({ opening: 3000, spendable: 800, months: 2, expected: 3800 });
    expect(mainBalanceAtStart(rows, { amount: 3000, month: "2026-10" }, 2026, 12)).toBe(3800);
    expect(mainBalanceAtStart(rows, { amount: 3000, month: "2026-10" }, 2026, 11)).toBe(4000);
    expect(mainBalanceAtStart(rows, { amount: 3000, month: "2026-10" }, 2026, 10)).toBe(3000);
    expect(mainBalanceAtStart(rows, { amount: 3000, month: "2026-12" }, 2026, 11)).toBeNull();
  });
});

describe("cash carried between months", () => {
  const rows = [
    { year: 2026, month: 9, spendable: 100 },
    { year: 2026, month: 10, spendable: 250.5 },
    { year: 2026, month: 11, spendable: -50 },
  ];
  it("opens each month with the previous closing, from the main account balance", () => {
    const c = cashCarry(rows, { amount: 4000, month: "2026-10" });
    expect(c.has("2026-9")).toBe(false);
    expect(c.get("2026-10")).toEqual({ opening: 4000, closing: 4250.5 });
    expect(c.get("2026-11")).toEqual({ opening: 4250.5, closing: 4200.5 });
    expect(cashOpeningFor(rows, { amount: 4000, month: "2026-10" }, 2026, 12)).toBe(4200.5);
    expect(cashOpeningFor(rows, { amount: 4000, month: "2026-10" }, 2026, 9)).toBeNull();
  });
  it("follows the real transfers to the pockets when the import read them", () => {
    // Planned 300 € to the pockets, but 200 € really moved: the main account keeps 100 € more.
    const real = [
      { year: 2026, month: 10, spendable: 250, totalPockets: 300, input: { mainToPockets: 200 } },
      { year: 2026, month: 11, spendable: 50, totalPockets: 100 },
    ];
    const c = cashCarry(real, { amount: 1000, month: "2026-10" });
    expect(c.get("2026-10")).toEqual({ opening: 1000, closing: 1350 });
    expect(c.get("2026-11")).toEqual({ opening: 1350, closing: 1400 });
    // Money taken back from the pockets counts as negative moves.
    expect(
      cashCarry([{ year: 2026, month: 10, spendable: 0, totalPockets: 300, input: { mainToPockets: -500 } }], undefined).get("2026-10")!
        .closing,
    ).toBe(800);
  });
  it("starts from 0 without a main account balance", () => {
    expect(cashCarry(rows, { amount: 0, month: "" }).get("2026-11")).toEqual({ opening: 350.5, closing: 300.5 });
    expect(cashOpeningFor(rows, undefined, 2026, 11)).toBe(350.5);
  });
});

describe("pocket check of the current month", () => {
  const cash = (year: number, month: number, p: Partial<CheckRow> = {}): CheckRow => ({
    ...row(year, month),
    spendable: 1000,
    totalPockets: 3713.75,
    ...p,
  });
  const saved = [cash(2026, 10), cash(2026, 11), cash(2026, 12)];

  it("start of month counts the saved months before it, even when this month is saved early", () => {
    const rows = checkRows(saved, { year: 2026, month: 12 }, "close", null);
    expect(rows.map((r) => r.month)).toEqual([10, 11]);
  });

  it("current month adds the simulated month on top of the months before it", () => {
    const sim = cash(2026, 12, { tvaPocket: 400, urssafDebitPaid: 900 });
    const rows = checkRows(saved, { year: 2026, month: 12 }, "current", sim);
    expect(rows).toHaveLength(3);
    expect(rows[2]).toBe(sim);
    const b = pocketBalances(rows, { tva: 0, urssaf: 0, isCfe: 0 });
    expect(b.tva.expected).toBe(3600);
    expect(b.urssaf.expected).toBe(1575 * 3 - 900);
  });

  it("leaves out of the pocket a tax the main account paid itself", () => {
    const sim = cash(2026, 12, {
      tvaPocket: 1795.03,
      tvaPaid: 1795,
      isCfePocket: 0,
      isCfePaid: 1017,
      input: { paidFromMain: { tva: 1795, isCfe: 2000 } },
    });
    const b = pocketBalances(checkRows(saved, { year: 2026, month: 12 }, "current", sim), { tva: 0, urssaf: 0, isCfe: 0 });
    expect(b.tva).toEqual({ opening: 0, provisioned: 4995.03, paid: 0, expected: 4995.03, fromMain: 1795 });
    // Never more than the payment itself.
    expect(b.isCfe.fromMain).toBe(1017);
    expect(b.isCfe.expected).toBe(1077.5);
    expect(sumBalances([b.tva, b.isCfe]).fromMain).toBe(2812);
  });

  it("current month with nothing known for it is the start of month", () => {
    expect(checkRows(saved, { year: 2026, month: 12 }, "current", null)).toEqual(
      checkRows(saved, { year: 2026, month: 12 }, "close", null),
    );
  });

  it("simulates a partial month with the usual pocket math", () => {
    const sim = simulateMonth(
      {
        year: 2026,
        month: 12,
        revenue: 6000,
        revenueBasis: "TTC",
        expenses: 1200,
        expensesBasis: "TTC",
        netRemuneration: 0,
        urssafDebitPaid: 300,
        mainToPockets: 250,
      },
      { ...DEFAULT_SETTINGS, urssafMinAnnual: 0, cfeMonthly: 0 },
      [],
    );
    expect(sim.tvaPocket).toBe(800);
    expect(sim.urssafPocket).toBe(0);
    expect(sim.urssafDebitPaid).toBe(300);
    expect(sim.isCfePocket).toBe(600);
    expect(sim.input).toEqual({ mainToPockets: 250 });
    const main = mainBalance([sim], { amount: 0, month: "2026-12" })!;
    // The pockets not sent yet are still on the main account.
    expect(main.expected).toBe(sim.spendable + sim.totalPockets! - 250);
  });
});
