import { toCents, toEuros } from "../money";
import { effectiveSchedule, rulesOf } from "../legal-forms";
import { addMonths, byMonth, fromMonthIndex, monthIndex, isoMonthIndex, type YearMonth } from "../months";
import {
  type PocketAmounts,
  type Settings,
  computeIsCents,
  debtShareCents,
  imposedShareCents,
  isCatchUpTargetCents,
  isEarlierFor,
} from "../pockets";
import { POCKETS, type PlanRow, type Pocket, lastSaved, pocketBalances, provisionOf } from "./balances";
import { type PlanEntry, imposedDebit, isUrssafDebitMonth, lastUrssafDebit, projectYear } from "./projection";

/** Tax and social payment calendar, and the months still to save. */

export type DeadlineKind =
  | "tva" // CA3 return for a month or a quarter
  | "tvaAcompte" // simplified regime acompte (July, December), until 2026
  | "tvaAnnual" // simplified regime CA12 balance (May), for years up to 2026
  | "tvaOverdue" // TVA of past periods not paid yet (shown today)
  | "urssafDebit" // TNS provisional debit (échéancier)
  | "urssafDsn" // SAS/SASU contributions of a month or quarter, paid with the DSN
  | "urssafReg" // regularisation of last year's contributions
  | "urssafDebt" // a debt entered in the settings (arrears), shown today once overdue
  | "isAcompte"
  | "isSolde"
  | "irSolde" // income tax on the profit of year N (taxRegime IR), around September N+1
  | "cfe"
  | "cfeAcompte";

export interface Deadline {
  /** Due date, YYYY-MM-DD. */
  date: string;
  pocket: Pocket;
  kind: DeadlineKind;
  /** Year the payment is about (TVA period, IS exercise, URSSAF year, CFE year). */
  year: number;
  /** TVA period months, or the acompte number (1-4) in `months[0]`. */
  months: number[];
  /** Amount due; negative = a credit or refund expected. */
  amount: number;
  /** The amount uses months that are not saved yet (estimated from the recent average). */
  estimate: boolean;
  /** The date itself is approximate (URSSAF regularisation). */
  approxDate: boolean;
  /** Name typed for a debt. */
  label?: string;
  /** What the pocket should hold just before this payment, after the transfers due by then. */
  balanceBefore: number;
  /** balanceBefore < amount: the pocket will be short. */
  short: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** The date, moved to the next Monday when it falls on a weekend (public holidays are not handled). */
export function nextWorkday(y: number, m: number, d: number): string {
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  if (dow === 6) dt.setUTCDate(dt.getUTCDate() + 2);
  if (dow === 0) dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

/** Second working day after 1 May (CA12 and liasse deadline), weekends skipped. */
export function secondWorkdayAfterMay1(y: number): string {
  const dt = new Date(Date.UTC(y, 4, 1));
  let n = 0;
  while (n < 2) {
    dt.setUTCDate(dt.getUTCDate() + 1);
    const dow = dt.getUTCDay();
    if (dow !== 0 && dow !== 6) n++;
  }
  return dt.toISOString().slice(0, 10);
}

/** The year from 2027 on has no simplified TVA regime (loi de finances 2025, art. 38). */
const TVA_SIMPLIFIED_LAST_YEAR = 2026;
/** No IS acomptes when the reference IS is at most this amount (CGI art. 1668). */
const IS_ACOMPTE_THRESHOLD = 3000;
/** CFE acompte on 15 June when last year's CFE was at least this amount. */
const CFE_ACOMPTE_THRESHOLD = 3000;
/** No simplified-regime TVA acomptes when last year's TVA was under this amount. */
const TVA_ACOMPTE_THRESHOLD = 1000;

/**
 * Upcoming tax and contribution deadlines from `today` (YYYY-MM-DD) over `horizonMonths`, with
 * their estimated amounts and what each pocket should hold by then.
 *
 * Amounts come from the saved months; months not saved yet use the average pockets of the last
 * three saved months. Pocket balances start from the expected balance after the saved months
 * (pocketBalances), add each later month's estimated transfer on the 1st of the month after it,
 * and subtract the earlier deadlines of the same pocket.
 */
export function deadlines(
  entries: PlanEntry[],
  settings: Settings,
  today: string,
  horizonMonths = 12,
  /** Pocket transfers to use for months not saved yet instead of the recent average (cash forecast). */
  future?: (year: number, month: number) => PocketAmounts | null,
): Deadline[] {
  const last = lastSaved(entries);
  if (!last) return [];
  const [ty, tm, td] = today.split("-").map(Number);
  const endMonth = addMonths(ty, tm, horizonMonths);
  const end = iso(endMonth.year, endMonth.month, td);
  const byKey = new Map(entries.map((e) => [monthIndex(e.year, e.month), e]));
  const firstKey = Math.min(...entries.map((e) => monthIndex(e.year, e.month)));
  const recent = [...entries].sort((a, b) => byMonth(b, a)).slice(0, 3);
  const avg = (f: (r: PlanEntry) => number) => Math.round(recent.reduce((s, r) => s + toCents(f(r)), 0) / recent.length);
  // URSSAF: the contributions owed, without an imposed échéancier's advance, which is added per month below.
  // IS: what the months owe, so a month whose IS was skipped does not lower the estimate.
  const avgCents = {
    tva: avg((r) => r.tvaPocket),
    urssaf: avg((r) => r.urssafOwed ?? r.urssafPocket),
    isCfe: avg((r) => r.isAmount + r.cfeProvision),
  };
  // Skipped IS not caught up by the saved months yet: spread evenly over the months up to its catch-up end.
  const lastKey = monthIndex(last.year, last.month);
  const afterLast = fromMonthIndex(lastKey + 1);
  const isEarlier = isEarlierFor(entries, afterLast.year, afterLast.month);
  const isBacklog = isCatchUpTargetCents(isEarlier.skips, settings, afterLast.year, afterLast.month);
  const isBacklogLeft = Math.max(0, isBacklog.owedCents - toCents(isEarlier.caughtUp));
  const isCatchUpShare = (k: number) =>
    isBacklogLeft > 0 && k > lastKey && k <= Math.max(isBacklog.until, lastKey + 1)
      ? Math.round(isBacklogLeft / Math.max(1, isBacklog.until - lastKey))
      : 0;
  const imposedOn = rulesOf(settings.legalForm).regularisation;

  /** Pocket transfer of a month in cents, saved or estimated; 0 before the first saved month. */
  const monthPocket = (y: number, m: number, p: Pocket): { cents: number; est: boolean } => {
    const k = monthIndex(y, m);
    if (k < firstKey) return { cents: 0, est: false };
    const e = byKey.get(k);
    if (e) return { cents: toCents(provisionOf(e, p)), est: false };
    const f = future?.(y, m);
    if (f) return { cents: toCents(f[p]), est: true };
    if (p === "urssaf" && imposedOn)
      return {
        cents: Math.max(avgCents.urssaf, imposedShareCents(settings.urssafImposed, y, m)) + debtShareCents(settings.urssafDebts, y, m),
        est: true,
      };
    if (p === "isCfe") return { cents: avgCents.isCfe + isCatchUpShare(k), est: true };
    return { cents: avgCents[p], est: true };
  };
  const sumPocket = (y: number, months: number[], p: Pocket) => {
    let cents = 0;
    let est = false;
    for (const m of months) {
      const x = monthPocket(y, m, p);
      cents += x.cents;
      est ||= x.est;
    }
    return { cents, est };
  };
  const years = [ty - 1, ty, ty + 1];
  const yearIs = new Map<number, number | null>();
  const isOf = (y: number) => {
    if (!yearIs.has(y)) {
      const p = projectYear(entries, settings, y);
      yearIs.set(y, p ? toCents(p.isProjected) : null);
    }
    return yearIs.get(y)!;
  };
  const yearEstimated = (y: number) => (projectYear(entries, settings, y)?.estimatedMonths ?? 0) > 0;

  type Raw = Omit<Deadline, "balanceBefore" | "short" | "amount"> & { cents: number };
  const raw: Raw[] = [];
  const add = (r: Omit<Raw, "approxDate"> & { approxDate?: boolean }) => raw.push({ approxDate: false, ...r });

  // ----- TVA -----
  for (const y of years) {
    if (settings.tvaSimplified && y <= TVA_SIMPLIFIED_LAST_YEAR) {
      const all = Array.from({ length: 12 }, (_, i) => i + 1);
      const prev = sumPocket(y - 1, all, "tva");
      const hasPrev = entries.some((e) => e.year === y - 1);
      // TVA already paid for the year: what was recorded in its saved months (May pays last year's CA12),
      // plus the acomptes of months not saved yet.
      let acomptes = entries.filter((e) => e.year === y && e.month !== 5).reduce((sum, e) => sum + toCents(e.tvaPaid ?? 0), 0);
      if (hasPrev && prev.cents >= toCents(TVA_ACOMPTE_THRESHOLD)) {
        const jul = Math.round(prev.cents * 0.55);
        const dec = Math.round(prev.cents * 0.4);
        if (!byKey.has(monthIndex(y, 7))) acomptes += jul;
        if (!byKey.has(monthIndex(y, 12))) acomptes += dec;
        add({
          date: nextWorkday(y, 7, settings.tvaDueDay),
          pocket: "tva",
          kind: "tvaAcompte",
          year: y,
          months: [7],
          cents: jul,
          estimate: prev.est,
        });
        add({
          date: nextWorkday(y, 12, settings.tvaDueDay),
          pocket: "tva",
          kind: "tvaAcompte",
          year: y,
          months: [12],
          cents: dec,
          estimate: prev.est,
        });
      }
      const total = sumPocket(y, all, "tva");
      if (entries.some((e) => e.year === y) || total.cents)
        add({
          date: secondWorkdayAfterMay1(y + 1),
          pocket: "tva",
          kind: "tvaAnnual",
          year: y,
          months: all,
          cents: total.cents - acomptes,
          estimate: total.est || prev.est,
        });
    } else {
      const periods =
        settings.tvaFiling === "monthly"
          ? Array.from({ length: 12 }, (_, i) => [i + 1])
          : [
              [1, 2, 3],
              [4, 5, 6],
              [7, 8, 9],
              [10, 11, 12],
            ];
      for (const months of periods) {
        const lastM = months[months.length - 1];
        if (monthIndex(y, lastM) < firstKey) continue;
        const due = lastM === 12 ? nextWorkday(y + 1, 1, settings.tvaDueDay) : nextWorkday(y, lastM + 1, settings.tvaDueDay);
        const s = sumPocket(y, months, "tva");
        add({ date: due, pocket: "tva", kind: "tva", year: y, months, cents: s.cents, estimate: s.est });
      }
    }
  }

  // ----- URSSAF -----
  const rules = rulesOf(settings.legalForm);
  const schedule = effectiveSchedule(settings.legalForm, settings.urssafSchedule);
  const debit = toCents(lastUrssafDebit(entries));
  if (rules.regime === "assimile") {
    // SAS / SASU (DSN): each month's contributions (the URSSAF pocket) are paid on the 15th of the
    // next month, or the quarter's on the 15th of the month after the quarter.
    const periods =
      schedule === "dsnQuarterly"
        ? [
            [1, 2, 3],
            [4, 5, 6],
            [7, 8, 9],
            [10, 11, 12],
          ]
        : Array.from({ length: 12 }, (_, i) => [i + 1]);
    for (const y of years) {
      for (const months of periods) {
        const lastM = months[months.length - 1];
        if (monthIndex(y, lastM) < firstKey) continue;
        const s = sumPocket(y, months, "urssaf");
        if (!s.cents) continue;
        const due = lastM === 12 ? nextWorkday(y + 1, 1, 15) : nextWorkday(y, lastM + 1, 15);
        add({ date: due, pocket: "urssaf", kind: "urssafDsn", year: y, months, cents: s.cents, estimate: s.est });
      }
    }
  } else {
    // The imposed échéancier gives the exact debits of its year; other years repeat the last debit seen.
    for (const y of years) {
      for (let m = 1; m <= 12; m++) {
        const imposed = rules.regularisation ? imposedDebit(settings, y, m) : null;
        const cents = imposed !== null ? toCents(imposed) : isUrssafDebitMonth(schedule, m) ? debit : 0;
        if (!cents) continue;
        const day = schedule === "monthly20" ? 20 : 5;
        add({
          date: nextWorkday(y, m, day),
          pocket: "urssaf",
          kind: "urssafDebit",
          year: y,
          months: [m],
          cents,
          estimate: imposed === null,
        });
      }
    }
  }
  for (const y of rules.regularisation ? years : []) {
    const p = projectYear(entries, settings, y);
    if (!p || p.actual.urssafDebits === 0) continue;
    add({
      date: iso(y + 1, 9, 5),
      pocket: "urssaf",
      kind: "urssafReg",
      year: y,
      months: [],
      cents: toCents(p.urssafRegularisation),
      estimate: p.estimatedMonths > 0,
      approxDate: true,
    });
  }

  // Debts typed in the settings: on their due date, or today once it has passed (remove a debt once it is paid).
  if (rules.regime === "tns")
    for (const d of settings.urssafDebts ?? []) {
      if (!(d.amount > 0)) continue;
      add({
        date: d.due < today ? today : d.due,
        pocket: "urssaf",
        kind: "urssafDebt",
        year: Number(d.due.slice(0, 4)),
        months: [Number(d.due.slice(5, 7))],
        cents: toCents(d.amount),
        estimate: false,
        label: d.label,
      });
    }

  // ----- IR (taxRegime IR) -----
  // The profit is taxed in the owner's income tax: shown as one payment of the year's provision around the
  // regularisation of September N+1 (withholding acomptes, if any, are taken from the owner's own account).
  if (settings.taxRegime === "IR") {
    for (const y of years) {
      const own = isOf(y);
      if (own !== null && own > 0)
        add({
          date: iso(y + 1, 9, 25),
          pocket: "isCfe",
          kind: "irSolde",
          year: y,
          months: [],
          cents: own,
          estimate: yearEstimated(y),
          approxDate: true,
        });
    }
  }

  // ----- IS -----
  // A long first exercise (closing 31 December of settings.firstExerciseEnd) has no acomptes; its IS,
  // with the reduced-rate threshold prorated to its length, is paid on 15 May of the year after.
  const firstYear = fromMonthIndex(firstKey).year;
  const isRegime = settings.taxRegime !== "IR";
  const fe = isRegime && settings.firstExerciseEnd && settings.firstExerciseEnd >= firstYear ? settings.firstExerciseEnd : 0;
  const recentProfit = avg((r) => r.isBase) * 12;
  const yearProfit = (y: number) => {
    const p = projectYear(entries, settings, y);
    return p ? toCents(p.projected.profit) : y > last.year ? recentProfit : 0;
  };
  let firstIs: number | null = null;
  let firstMonths = 12;
  if (fe) {
    firstMonths = monthIndex(fe, 12) - firstKey + 1;
    let profit = 0;
    for (let y = firstYear; y <= fe; y++) profit += yearProfit(y);
    firstIs = computeIsCents(profit, 0, { ...settings, isReducedThreshold: (settings.isReducedThreshold * firstMonths) / 12 }).amount;
    add({
      date: nextWorkday(fe + 1, 5, 15),
      pocket: "isCfe",
      kind: "isSolde",
      year: fe,
      months: [firstYear],
      cents: firstIs,
      estimate: true,
    });
  }
  for (const y of isRegime ? years : []) {
    if (fe && y <= fe) continue;
    // Reference IS: last closed exercise, brought back to 12 months for the long first one.
    const ref = fe && y === fe + 1 ? Math.round(((firstIs ?? 0) * 12) / firstMonths) : isOf(y - 1);
    let acomptes = 0;
    if (ref !== null && ref > toCents(IS_ACOMPTE_THRESHOLD)) {
      [3, 6, 9, 12].forEach((m, i) => {
        const cents = i < 3 ? Math.round(ref / 4) : ref - 3 * Math.round(ref / 4);
        acomptes += cents;
        add({
          date: nextWorkday(y, m, 15),
          pocket: "isCfe",
          kind: "isAcompte",
          year: y,
          months: [i + 1],
          cents,
          estimate: fe ? true : yearEstimated(y - 1),
        });
      });
    }
    const own = isOf(y);
    if (own !== null)
      add({
        date: nextWorkday(y + 1, 5, 15),
        pocket: "isCfe",
        kind: "isSolde",
        year: y,
        months: [],
        cents: own - acomptes,
        estimate: yearEstimated(y),
      });
  }

  // ----- CFE -----
  const cfe = settings.cfeExempt ? 0 : toCents(settings.cfeMonthly) * 12;
  if (cfe > 0) {
    for (const y of years) {
      if (monthIndex(y, 12) < firstKey) continue;
      // No CFE the year the company was created (taken as the first saved year when a first exercise is set).
      if (fe && y === firstYear) continue;
      const acompte = cfe >= toCents(CFE_ACOMPTE_THRESHOLD) ? Math.round(cfe / 2) : 0;
      if (acompte)
        add({ date: nextWorkday(y, 6, 15), pocket: "isCfe", kind: "cfeAcompte", year: y, months: [], cents: acompte, estimate: true });
      add({ date: nextWorkday(y, 12, 15), pocket: "isCfe", kind: "cfe", year: y, months: [], cents: cfe - acompte, estimate: true });
    }
  }

  // ----- TVA of past periods not paid yet -----
  const pastTva = raw.filter((r) => r.pocket === "tva" && r.date < today);
  if (pastTva.length) {
    const owed = pastTva.reduce((sum, r) => sum + r.cents, 0);
    const paidSince = entries.filter((e) => e.year >= years[0]).reduce((sum, e) => sum + toCents(e.tvaPaid ?? 0), 0);
    if (owed - paidSince > 0) {
      add({
        date: today,
        pocket: "tva",
        kind: "tvaOverdue",
        year: ty,
        months: pastTva.flatMap((r) => r.months.map((m) => r.year * 100 + m)),
        cents: owed - paidSince,
        estimate: pastTva.some((r) => r.estimate),
      });
    }
  }

  // ----- pocket balances along the way -----
  const upcoming = raw
    .filter((r) => r.date >= today && r.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date) || POCKETS.indexOf(a.pocket) - POCKETS.indexOf(b.pocket));
  const start = pocketBalances(entries, settings.pocketOpening);
  const balance: Record<Pocket, number> = {
    tva: toCents(start.tva.expected),
    urssaf: toCents(start.urssaf.expected),
    isCfe: toCents(start.isCfe.expected),
  };
  // Transfers of the months after the last saved one, each on the 1st of the following month.
  const transfers: { date: string; y: number; m: number }[] = [];
  for (let k = monthIndex(last.year, last.month) + 1; ; k++) {
    const { year: y, month: m } = fromMonthIndex(k);
    const date = m === 12 ? iso(y + 1, 1, 1) : iso(y, m + 1, 1);
    if (date > end) break;
    transfers.push({ date, y, m });
  }
  let ti = 0;
  return upcoming.map((r) => {
    while (ti < transfers.length && transfers[ti].date <= r.date) {
      for (const p of POCKETS) balance[p] += monthPocket(transfers[ti].y, transfers[ti].m, p).cents;
      ti++;
    }
    const before = balance[r.pocket];
    if (r.cents > 0) balance[r.pocket] -= r.cents;
    const { cents, ...rest } = r;
    return { ...rest, amount: toEuros(cents), balanceBefore: toEuros(before), short: cents > 0 && before < cents };
  });
}

/**
 * Finished months not saved yet: from the business start (YYYY-MM, when set), else the first saved
 * month, to the month before `today` (YYYY-MM-DD). Empty when nothing is saved (the empty history
 * already says what to do).
 */
export function unsavedMonths(rows: Pick<PlanRow, "year" | "month">[], today: string, businessStart = ""): YearMonth[] {
  if (!rows.length) return [];
  const [ty, tm] = today.split("-").map(Number);
  const saved = new Set(rows.map((r) => monthIndex(r.year, r.month)));
  const first = businessStart ? isoMonthIndex(businessStart) : Math.min(...saved);
  const out: YearMonth[] = [];
  for (let k = first; k < monthIndex(ty, tm); k++) {
    if (!saved.has(k)) out.push(fromMonthIndex(k));
  }
  return out;
}
