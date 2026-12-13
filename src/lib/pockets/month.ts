/** The split of one month into the TVA, URSSAF and IS + CFE pockets, and what is left to spend. */

import { rulesOf } from "../legal-forms";
import { round2, toCents, toEuros } from "../money";
import { fromMonthIndex } from "../months";
import { assetMonthCents, priorAssetsFor } from "./assets";
import { priorProfitFor, type HistoryRow } from "./history";
import { computeIsCents, isCatchUpEnd, isCatchUpTargetCents, isEarlierFor, type IsSkip } from "./is";
import {
  DEFAULT_SETTINGS,
  RENTAL_SOCIAL_LEVIES,
  type AmountBasis,
  type DatedAsset,
  type HtTtc,
  type MonthInput,
  type MonthResult,
  type Settings,
} from "./model";
import {
  computeUrssafCents,
  debtSavedFor,
  debtTarget,
  imposedSavedFor,
  imposedTarget,
  priorUrssafFor,
  smoothUrssaf,
  type DebtStatus,
  type ImposedStatus,
  type PriorUrssaf,
} from "./urssaf";

/** Splits an amount into HT / TVA / TTC, in cents. */
function splitCents(amount: number, basis: AmountBasis, rate: number): { ht: number; tva: number; ttc: number } {
  const cents = toCents(amount);
  if (basis === "HT") {
    const tva = Math.round(cents * rate);
    return { ht: cents, tva, ttc: cents + tva };
  }
  const ht = Math.round(cents / (1 + rate));
  return { ht, tva: cents - ht, ttc: cents };
}

export function splitAmount(amount: number, basis: AmountBasis, rate: number): HtTtc {
  const c = splitCents(amount, basis, rate);
  return { ht: toEuros(c.ht), tva: toEuros(c.tva), ttc: toEuros(c.ttc) };
}

/**
 * The pocket split for one month. The `prior*` arguments come from the saved history (see
 * `computeMonthAfter`) and default to an empty year.
 */
export function computeMonth(
  input: MonthInput,
  settings: Settings = DEFAULT_SETTINGS,
  priorProfitYtd = 0,
  priorUrssaf: PriorUrssaf = { saved: 0, months: 0 },
  priorAssets: DatedAsset[] = [],
  /** What earlier months saved toward the imposed échéancier and toward the debts (see `computeMonthAfter`). */
  urssafEarlier: { imposedSaved: number; debtSaved: number } = { imposedSaved: 0, debtSaved: 0 },
  /** Earlier months whose IS was skipped, and what later months already caught up (see `computeMonthAfter`). */
  isEarlier: { skips: IsSkip[]; caughtUp: number } = { skips: [], caughtUp: 0 },
): MonthResult {
  const rev = splitCents(input.revenue, input.revenueBasis, settings.tvaRate);
  const exp = splitCents(input.expenses, input.expensesBasis, input.expensesTvaRate ?? settings.tvaRate);
  const netRem = toCents(input.netRemuneration);

  const tvaPocket = rev.tva - exp.tva;
  const rules = rulesOf(settings.legalForm);
  const ir = settings.taxRegime === "IR";
  const assets = (input.assets ?? []).map((a) => ({ ...a, year: input.year, month: input.month }));
  const assetsHt = assets.reduce((sum, a) => sum + toCents(a.amountHt), 0);
  const depreciation = [...priorAssets, ...assets].reduce((sum, a) => sum + assetMonthCents(a, input.year, input.month), 0);
  const profitBeforePay = rev.ht - exp.ht + assetsHt - depreciation;
  // A TNS manager at IR pays contributions on the profit, and the pay is a drawing rather than a cost.
  // The rate applies to income after contributions, hence rate / (1 + rate) on the profit before them.
  const onProfit = ir && rules.regime === "tns" && settings.legalForm !== "SCI";
  const urssafFromPay = onProfit
    ? Math.round((Math.max(0, profitBeforePay) * settings.urssafRate) / (1 + settings.urssafRate))
    : Math.round(netRem * settings.urssafRate);
  const priorUrssafCents = toCents(priorUrssaf.saved);
  const skipUrssaf = !!input.skipUrssaf;
  const urssafDue = computeUrssafCents(
    urssafFromPay,
    { savedCents: priorUrssafCents, months: priorUrssaf.months },
    rules.minimumContributions ? (settings.urssafMinAnnual ?? 0) : 0,
  );
  const urssaf = skipUrssaf ? { pocket: 0, topUp: 0, minYtd: urssafDue.minYtd } : urssafDue;
  // An imposed échéancier (TNS only) raises the pocket to what the debits need, catching up any shortfall
  // since the first debit's period began (a skipped month, a month saved before the échéancier was set).
  const imposed = rules.regularisation ? imposedTarget(settings.urssafImposed, input.year, input.month) : null;
  const imposedSavedCents = toCents(urssafEarlier.imposedSaved);
  // What is still missing for the next debit is spread evenly over the months left before it, so a month saved
  // before the échéancier was set, or a skipped one, is caught up gradually rather than all at once.
  const spread = (need: number, saved: number, left: number) => Math.max(0, Math.round((need - saved) / left));
  const imposedWanted = imposed ? spread(imposed.needCents, imposedSavedCents, imposed.monthsLeft) : 0;
  let imposedTopUpDue = imposed ? Math.max(0, imposedWanted - urssafDue.pocket) : 0;
  let imposedTopUp = skipUrssaf ? 0 : imposedTopUpDue;
  // Debts come on top: each month saves its share, and a skipped month's share is caught up after.
  const debt = rules.regime === "tns" ? debtTarget(settings.urssafDebts, input.year, input.month) : null;
  const debtSavedCents = toCents(urssafEarlier.debtSaved);
  let debtPartDue = debt ? spread(debt.needCents, debtSavedCents, debt.monthsLeft) : 0;
  // Lissage: the next debit and the debts due by then, as one even amount over the months left before the debit.
  // Each debt's due date stays a checkpoint, so the pocket is never short when a debt is paid.
  const smooth = settings.urssafSmooth && imposed?.next ? smoothUrssaf(settings.urssafDebts, input.year, input.month, imposed) : null;
  let smoothDebt: DebtStatus | null = null;
  if (smooth) {
    const debtMissing = Math.max(0, smooth.debtNeedCents - debtSavedCents);
    const imposedMissing = Math.max(0, imposed!.needCents - imposedSavedCents);
    const monthly = Math.max(
      Math.round((debtMissing + imposedMissing) / imposed!.monthsLeft),
      ...smooth.checkpoints.map((c) => Math.round(Math.max(0, c.needCents - debtSavedCents) / c.months)),
    );
    debtPartDue = Math.min(monthly, debtMissing);
    imposedTopUpDue = Math.max(0, monthly - debtPartDue - urssafDue.pocket);
    imposedTopUp = skipUrssaf ? 0 : imposedTopUpDue;
    if (!debt && smooth.next)
      smoothDebt = {
        target: toEuros(smooth.debtNeedCents),
        saved: toEuros(debtSavedCents),
        monthsLeft: imposed!.monthsLeft,
        part: 0,
        next: smooth.next,
      };
  }
  const debtPart = skipUrssaf ? 0 : debtPartDue;
  const urssafPocket = urssaf.pocket + imposedTopUp + debtPart;
  // A skipped month still owes (and deducts) the contributions on its pay, but not the floor top-up. The
  // imposed extra is an advance URSSAF pays back at the regularisation, not a cost: it is not deducted.
  const urssafDeducted = skipUrssaf ? urssafFromPay : urssaf.pocket;
  // Dividends received carry no TVA; under mère-fille (IS only) just the quote-part is taxed.
  const dividends = toCents(input.dividendsIn ?? 0);
  const dividendsTaxed = !ir && settings.motherDaughter ? Math.round(dividends * settings.motherDaughterRate) : dividends;
  const isBase = profitBeforePay - (onProfit ? 0 : netRem) - urssafDeducted + dividendsTaxed;
  const prior = toCents(priorProfitYtd);
  const is = ir
    ? {
        reduced: 0,
        normal: 0,
        amount: Math.round(Math.max(0, isBase) * (settings.tmi + (settings.legalForm === "SCI" ? RENTAL_SOCIAL_LEVIES : 0))),
      }
    : computeIsCents(isBase, prior, settings);
  const cfe = settings.cfeExempt ? 0 : toCents(settings.cfeMonthly);
  // A skipped month sets no IS aside; the following months catch it up evenly by the exercise's end. A
  // skipped month makes no catch-up either: its share rolls over to the next months.
  const skipIs = !!input.skipIs;
  const catchUp = isCatchUpTargetCents(isEarlier.skips, settings, input.year, input.month);
  const caughtUpCents = toCents(isEarlier.caughtUp);
  const isCatchUp = skipIs ? 0 : Math.max(0, Math.min(catchUp.targetCents, catchUp.owedCents) - caughtUpCents);
  const isSkipped = skipIs ? is.amount : 0;
  const backlogLeft = catchUp.owedCents - caughtUpCents - isCatchUp + isSkipped;
  const backlogUntil = Math.max(catchUp.until, skipIs ? isCatchUpEnd(settings, input.year, input.month) : 0);
  const isCfePocket = (skipIs ? 0 : is.amount) + isCatchUp + cfe;
  // A TVA credit does not come back this month, it only lowers a later return: count it as 0.
  const totalPockets = Math.max(0, tvaPocket) + urssafPocket + isCfePocket;
  // CCA and other movements never change the pockets, but they are real cash in or out.
  const ccaNet = toCents(input.ccaIn ?? 0) - toCents(input.ccaOut ?? 0);
  const otherNet =
    toCents(input.otherIn ?? 0) + toCents(input.loanIn ?? 0) + toCents(input.capitalIn ?? 0) + dividends - toCents(input.otherOut ?? 0);
  const spendable = rev.ttc - exp.ttc - netRem - totalPockets + ccaNet + otherNet;

  return {
    revenue: { ht: toEuros(rev.ht), tva: toEuros(rev.tva), ttc: toEuros(rev.ttc) },
    expenses: { ht: toEuros(exp.ht), tva: toEuros(exp.tva), ttc: toEuros(exp.ttc) },
    netRemuneration: toEuros(netRem),
    tvaPocket: toEuros(tvaPocket),
    urssafPocket: toEuros(urssafPocket),
    urssafFromPay: toEuros(urssafFromPay),
    urssafFloorTopUp: toEuros(urssaf.topUp),
    urssafOwed: toEuros(urssafDeducted),
    urssafImposed: imposed
      ? {
          target: toEuros(imposed.needCents),
          saved: toEuros(imposedSavedCents),
          monthsLeft: imposed.monthsLeft,
          topUp: toEuros(imposedTopUp),
          next: imposed.next,
        }
      : null,
    urssafDebt: smoothDebt
      ? { ...smoothDebt, part: toEuros(debtPart) }
      : debt
        ? {
            target: toEuros(debt.needCents),
            saved: toEuros(debtSavedCents),
            monthsLeft: debt.monthsLeft,
            part: toEuros(debtPart),
            next: debt.next,
          }
        : null,
    urssafMinYtd: toEuros(urssaf.minYtd),
    urssafPriorYtd: toEuros(priorUrssafCents),
    assetsHt: toEuros(assetsHt),
    depreciation: toEuros(depreciation),
    isBase: toEuros(isBase),
    dividendsTaxed: toEuros(dividendsTaxed),
    isReducedPart: toEuros(is.reduced),
    isNormalPart: toEuros(is.normal),
    isAmount: toEuros(is.amount),
    cfeProvision: toEuros(cfe),
    isCfePocket: toEuros(isCfePocket),
    totalPockets: toEuros(totalPockets),
    spendable: toEuros(spendable),
    ccaNet: toEuros(ccaNet),
    urssafSkipped: toEuros(skipUrssaf ? urssafDue.pocket + imposedTopUpDue + debtPartDue : 0),
    isSkipped: toEuros(isSkipped),
    isCatchUp: toEuros(isCatchUp),
    isBacklog: backlogLeft > 0 ? { left: toEuros(backlogLeft), until: fromMonthIndex(backlogUntil) } : null,
    otherNet: toEuros(otherNet),
    priorProfitYtd: toEuros(prior),
    urssafDebitPaid: round2(input.urssafDebitPaid ?? 0),
    tvaPaid: round2(input.tvaPaid ?? 0),
    isCfePaid: round2(input.isCfePaid ?? 0),
    ccaIn: round2(input.ccaIn ?? 0),
    ccaOut: round2(input.ccaOut ?? 0),
    otherIn: round2(input.otherIn ?? 0),
    otherOut: round2(input.otherOut ?? 0),
    loanIn: round2(input.loanIn ?? 0),
    capitalIn: round2(input.capitalIn ?? 0),
    dividendsIn: round2(input.dividendsIn ?? 0),
  };
}

/** A month already computed, as the months after it need it. `input` is only read for its equipment. */
export type EarlierMonth = Pick<HistoryRow, "year" | "month" | "isBase" | "urssafPocket"> & {
  input?: Pick<MonthInput, "assets">;
  urssafImposed?: Pick<ImposedStatus, "topUp"> | null;
  urssafDebt?: Pick<DebtStatus, "part"> | null;
  isSkipped?: number;
  isCatchUp?: number;
};

/** What the saved months put aside toward the imposed échéancier and the debts in force for (year, month). */
function urssafEarlierFor(settings: Settings, earlier: EarlierMonth[], year: number, month: number) {
  const t = imposedTarget(settings.urssafImposed, year, month);
  const d = debtTarget(settings.urssafDebts, year, month);
  // With the lissage a debt can be saved for before its own period: count from the échéancier's start too.
  const smoothing = settings.urssafSmooth && t && (settings.urssafDebts ?? []).some((x) => x.amount > 0);
  const debtStart = smoothing ? Math.min(d?.start ?? Infinity, t.start) : d?.start;
  return {
    imposedSaved: t ? imposedSavedFor(earlier, t.start, year, month) : 0,
    debtSaved: debtStart !== undefined ? debtSavedFor(earlier, debtStart, year, month) : 0,
  };
}

/**
 * The pocket split for one month after `earlier` months: the year-to-date IS base and URSSAF reserve
 * of the same year and the equipment still depreciating. Months in `earlier` after `input` are ignored.
 */
export function computeMonthAfter(input: MonthInput, settings: Settings, earlier: EarlierMonth[]): MonthResult {
  return computeMonth(
    input,
    settings,
    priorProfitFor(earlier, input.year, input.month),
    priorUrssafFor(earlier, input.year, input.month),
    priorAssetsFor(earlier, input.year, input.month),
    urssafEarlierFor(settings, earlier, input.year, input.month),
    isEarlierFor(earlier, input.year, input.month),
  );
}
