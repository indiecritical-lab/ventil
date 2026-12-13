import { round2, toCents, toEuros } from "../money";
import { rulesOf } from "../legal-forms";
import { type Settings, computeIsCents } from "../pockets";

/** Pay vs dividends simulator: how a yearly budget splits best between pay and dividends. */

/** 2026 flat tax on dividends (PFU): 12.8% income tax + 18.6% social levies (LFSS 2026). */
export const PFU_IR = 0.128;
export const PFU_SOCIAL = 0.186;
/** Share of capital + premiums + CCA a TNS gérant can receive as dividends before TNS contributions apply. */
const DIVIDEND_FREE_SHARE = 0.1;

export interface PayMix {
  /** Part of the budget paid as remuneration (company cost, contributions included). */
  salaryCost: number;
  netPay: number;
  /** TNS contributions: on the pay, plus on dividends above the 10% allowance. */
  contributions: number;
  /** Extra IS the company pays because the dividend part stays in the profit. */
  extraIs: number;
  dividends: number;
  /** Income tax: on pay (after the 10% deduction) and the 12.8% PFU on dividends. */
  incomeTax: number;
  /** 18.6% social levies on the dividends within the allowance. */
  socialLevies: number;
  /** What reaches the manager after every tax and contribution. */
  inHand: number;
}

export interface PaySimInput {
  /** Cash the company can spend on the manager (cost for the company). */
  budget: number;
  /** The year's projected profit before taking the budget out (the budget is part of it). */
  profit: number;
  /** Dividends already received this year (they use the allowance). */
  dividendsPaid: number;
  /** CCA balance, part of the allowance base. */
  cca: number;
}

/**
 * One split of the budget: `salaryCost` as remuneration, the rest as dividends.
 *
 * Simplified model (an estimate, not advice): pay costs net × (1 + URSSAF rate) and is taxed at the
 * TMI on 90% of the net (10% deduction); the dividend part first bears the extra IS (marginal on the
 * year's profit), then the PFU, with TNS contributions at the URSSAF rate instead of the 18.6% on the
 * part above 10% of (capital + premiums + CCA).
 */
export function payMix(salaryCost: number, input: PaySimInput, s: Settings): PayMix {
  const budget = toCents(input.budget);
  const sal = Math.min(budget, Math.max(0, toCents(salaryCost)));
  const profit = Math.max(toCents(input.profit), budget);
  const is = (cents: number) => computeIsCents(cents, 0, s).amount;
  const net = Math.round(sal / (1 + s.urssafRate));
  const salaryIr = Math.round(net * 0.9 * s.tmi);
  const extraIs = is(profit - sal) - is(profit - budget);
  const dividends = budget - sal - extraIs;
  // Only a SARL/EURL gérant (TNS) pays contributions on dividends above 10%; elsewhere only the PFU.
  const allowance = rulesOf(s.legalForm).dividendTnsRule ? toCents(dividendAllowance(input, s)) : Number.POSITIVE_INFINITY;
  const free = Math.min(dividends, allowance);
  const excess = dividends - free;
  const divContrib = Math.round(excess * s.urssafRate);
  const divIr = Math.round(dividends * PFU_IR);
  const social = Math.round(free * PFU_SOCIAL);
  return {
    salaryCost: toEuros(sal),
    netPay: toEuros(net),
    contributions: toEuros(sal - net + divContrib),
    extraIs: toEuros(extraIs),
    dividends: toEuros(dividends),
    incomeTax: toEuros(salaryIr + divIr),
    socialLevies: toEuros(social),
    inHand: toEuros(net - salaryIr + dividends - divContrib - divIr - social),
  };
}

/**
 * Pay cost at which the dividend part exactly uses the 10% allowance (no TNS contributions on
 * dividends, as much dividend as possible). Null when the allowance is 0 or covers the whole budget.
 */
export function allowanceSplit(input: PaySimInput, s: Settings): number | null {
  if (!rulesOf(s.legalForm).dividendTnsRule) return null;
  const full = payMix(0, input, s);
  const allowance = dividendAllowance(input, s);
  if (allowance <= 0 || full.dividends <= allowance) return null;
  let lo = 0;
  let hi = input.budget;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (payMix(mid, input, s).dividends > allowance) lo = mid;
    else hi = mid;
  }
  return round2(hi);
}

/** Dividends still free of TNS contributions this year: 10% of (capital + premiums + CCA) - dividends received. */
export function dividendAllowance(input: Pick<PaySimInput, "cca" | "dividendsPaid">, s: Pick<Settings, "capitalSocial">): number {
  return toEuros(
    Math.max(
      0,
      Math.round((toCents(s.capitalSocial) + Math.max(0, toCents(input.cca))) * DIVIDEND_FREE_SHARE) - toCents(input.dividendsPaid),
    ),
  );
}

/** Net in hand for each share of the budget paid as pay, from 0% to 100% in `steps`. */
export function payCurve(input: PaySimInput, s: Settings, steps = 100): { share: number; inHand: number }[] {
  return Array.from({ length: steps + 1 }, (_, i) => ({ share: i / steps, inHand: payMix((input.budget * i) / steps, input, s).inHand }));
}

/** All pay, all dividends, and the best split (searched in 0.1% steps of the budget, plus the 10% allowance point). */
export function simulatePay(
  input: PaySimInput,
  s: Settings,
): { allPay: PayMix; allDividends: PayMix; best: PayMix; allowancePoint: PayMix | null } {
  const allPay = payMix(input.budget, input, s);
  const allDividends = payMix(0, input, s);
  const split = allowanceSplit(input, s);
  const allowancePoint = split === null ? null : payMix(split, input, s);
  let best = allDividends;
  const consider = (m: PayMix) => {
    if (m.inHand > best.inHand + 0.005) best = m;
  };
  for (let i = 1; i <= 1000; i++) consider(payMix((input.budget * i) / 1000, input, s));
  if (allowancePoint) consider(allowancePoint);
  return { allPay, allDividends, best, allowancePoint };
}
