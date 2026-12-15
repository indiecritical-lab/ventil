import type { MonthLines } from "../../bank/transactions";
import { diffSnapshots, snapshotOf } from "../../changelog";
import { round2 } from "../../money";
import {
  ccaPosition,
  computeMonth,
  computeMonthAfter,
  type AmountBasis,
  type FixedAsset,
  type MonthInput,
  type MonthResult,
  type PocketAmounts,
  type Settings,
} from "../../pockets";
import { cid } from "../scope";
import { logChange, resultsOf } from "./changes";
import { getDb } from "./connection";
import { getSettings, withDefaults } from "./settings";

export interface Entry extends MonthResult {
  id: number;
  year: number;
  month: number;
  input: MonthInput;
  note: string | null;
  /** Settings snapshot taken when the month was saved. */
  settings: Settings;
  /** Imported bank lines saved with the month; 0 when it was typed by hand. */
  lineCount: number;
  createdAt: string;
  updatedAt: string;
}

interface EntryRow {
  id: number;
  year: number;
  month: number;
  revenue: number;
  revenue_basis: AmountBasis;
  expenses: number;
  expenses_basis: AmountBasis;
  expenses_tva_rate: number | null;
  net_remuneration: number;
  urssaf_debit_paid: number;
  tva_paid: number;
  is_cfe_paid: number;
  cca_in: number;
  cca_out: number;
  other_in?: number;
  other_out?: number;
  loan_in?: number;
  capital_in?: number;
  dividends_in?: number;
  skip_urssaf?: number;
  skip_is?: number;
  main_to_pockets?: number | null;
  paid_from_main_json?: string | null;
  assets_json: string | null;
  categories_json: string | null;
  line_count?: number | null;
  note: string | null;
  settings_json: string;
  created_at: string;
  updated_at: string;
}

function rowInput(r: EntryRow): MonthInput {
  return {
    year: r.year,
    month: r.month,
    revenue: r.revenue,
    revenueBasis: r.revenue_basis,
    expenses: r.expenses,
    expensesBasis: r.expenses_basis,
    expensesTvaRate: r.expenses_tva_rate ?? undefined,
    netRemuneration: r.net_remuneration,
    urssafDebitPaid: r.urssaf_debit_paid,
    tvaPaid: r.tva_paid ?? 0,
    isCfePaid: r.is_cfe_paid ?? 0,
    ccaIn: r.cca_in ?? 0,
    ccaOut: r.cca_out ?? 0,
    otherIn: r.other_in ?? 0,
    otherOut: r.other_out ?? 0,
    loanIn: r.loan_in ?? 0,
    capitalIn: r.capital_in ?? 0,
    dividendsIn: r.dividends_in ?? 0,
    ...(r.main_to_pockets !== null && r.main_to_pockets !== undefined ? { mainToPockets: r.main_to_pockets } : {}),
    ...(r.paid_from_main_json ? { paidFromMain: JSON.parse(r.paid_from_main_json) as Partial<PocketAmounts> } : {}),
    ...(r.skip_urssaf ? { skipUrssaf: true } : {}),
    ...(r.skip_is ? { skipIs: true } : {}),
    ...(r.assets_json ? { assets: JSON.parse(r.assets_json) as FixedAsset[] } : {}),
    ...(r.categories_json ? { categories: JSON.parse(r.categories_json) as Record<string, number> } : {}),
  };
}

/**
 * Rebuilds full entries from rows (all years, oldest first), recomputing results in order so IS
 * thresholds, the URSSAF floor and equipment depreciation chain correctly.
 */
function hydrate(rows: EntryRow[]): Entry[] {
  const out: Entry[] = [];
  for (const r of rows) {
    const input = rowInput(r);
    const settings = withDefaults(JSON.parse(r.settings_json) as Partial<Settings>);
    out.push({
      ...computeMonthAfter(input, settings, out),
      id: r.id,
      year: r.year,
      month: r.month,
      input,
      note: r.note,
      settings,
      lineCount: r.line_count ?? 0,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }
  return out;
}

/** All saved months, oldest first (optionally one year). Results are recomputed from the inputs. */
export function listEntries(year?: number): Entry[] {
  const rows = getDb()
    .prepare("SELECT *, json_array_length(lines_json, '$.txs') AS line_count FROM entries WHERE company_id = ? ORDER BY year, month")
    .all(cid()) as EntryRow[];
  const all = hydrate(rows);
  return year === undefined ? all : all.filter((e) => e.year === year);
}

export function getEntry(year: number, month: number): Entry | undefined {
  return listEntries(year).find((e) => e.month === month);
}

export class CcaOverdrawnError extends Error {
  constructor(public available: number) {
    super(`CCA repayment exceeds the available balance (${available.toFixed(2)} €)`);
  }
}

/** The month's equipment (HT) is more than its expenses HT: it must be part of them. */
export class AssetsExceedError extends Error {
  constructor(public expensesHt: number) {
    super(`Equipment HT exceeds the month's expenses HT (${expensesHt.toFixed(2)} €)`);
  }
}

/** The imported bank lines saved with a month, or null. */
export function getLines(year: number, month: number): MonthLines | null {
  const row = getDb().prepare("SELECT lines_json FROM entries WHERE company_id = ? AND year = ? AND month = ?").get(cid(), year, month) as
    { lines_json: string | null } | undefined;
  return row?.lines_json ? (JSON.parse(row.lines_json) as MonthLines) : null;
}

/** Every saved month of the company from `from` to `to` (YYYY-MM, inclusive), with its imported lines (null if none). */
export function listLines(from: string, to: string): { year: number; month: number; lines: MonthLines | null }[] {
  const rows = getDb()
    .prepare(
      "SELECT year, month, lines_json FROM entries WHERE company_id = ? AND printf('%04d-%02d', year, month) BETWEEN ? AND ? ORDER BY year, month",
    )
    .all(cid(), from, to) as { year: number; month: number; lines_json: string | null }[];
  return rows.map((r) => ({ year: r.year, month: r.month, lines: r.lines_json ? (JSON.parse(r.lines_json) as MonthLines) : null }));
}

/**
 * Saves a month with `settings` (default: the current ones) as its snapshot, logs the change and
 * refreshes every stored result, since one month moves the IS threshold and depreciation of the
 * next ones. `opts.lines` replaces the saved bank lines; null drops them, undefined keeps them.
 */
export function upsertEntry(input: MonthInput, opts: { note?: string | null; settings?: Settings; lines?: MonthLines | null } = {}): Entry {
  const settings = opts.settings ?? getSettings();
  const others = listEntries().filter((e) => !(e.year === input.year && e.month === input.month));
  const cca = ccaPosition(others, getSettings().ccaOpening, input.year, input.month, input.ccaIn ?? 0, input.ccaOut ?? 0);
  if (cca.overdrawn) throw new CcaOverdrawnError(cca.available);
  const check = computeMonth(input, settings);
  if (check.assetsHt > check.expenses.ht + 0.005) throw new AssetsExceedError(check.expenses.ht);
  const d = getDb();
  const previous = getEntry(input.year, input.month);
  d.transaction(() => {
    d.prepare(
      `INSERT INTO entries (
         company_id, year, month, revenue, revenue_basis, expenses, expenses_basis, expenses_tva_rate,
         net_remuneration, urssaf_debit_paid, tva_paid, is_cfe_paid, cca_in, cca_out, other_in, other_out, loan_in, capital_in, dividends_in, main_to_pockets, paid_from_main_json, skip_urssaf, skip_is, assets_json, categories_json, note, settings_json,
         revenue_ht, revenue_ttc, expenses_ht, expenses_ttc, tva_pocket, urssaf_pocket,
         is_base, is_amount, cfe_provision, is_cfe_pocket, spendable
       ) VALUES (
         @company, @year, @month, @revenue, @revenueBasis, @expenses, @expensesBasis, @expensesTvaRate,
         @netRemuneration, @urssafDebitPaid, @tvaPaid, @isCfePaid, @ccaIn, @ccaOut, @otherIn, @otherOut, @loanIn, @capitalIn, @dividendsIn, @mainToPockets, @paidFromMainJson, @skipUrssaf, @skipIs, @assetsJson, @categoriesJson, @note, @settingsJson,
         0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
       )
       ON CONFLICT(company_id, year, month) DO UPDATE SET
         revenue = excluded.revenue, revenue_basis = excluded.revenue_basis,
         expenses = excluded.expenses, expenses_basis = excluded.expenses_basis,
         expenses_tva_rate = excluded.expenses_tva_rate,
         net_remuneration = excluded.net_remuneration, urssaf_debit_paid = excluded.urssaf_debit_paid,
         tva_paid = excluded.tva_paid, is_cfe_paid = excluded.is_cfe_paid,
         cca_in = excluded.cca_in, cca_out = excluded.cca_out, other_in = excluded.other_in, other_out = excluded.other_out, loan_in = excluded.loan_in, capital_in = excluded.capital_in, dividends_in = excluded.dividends_in, main_to_pockets = excluded.main_to_pockets, paid_from_main_json = excluded.paid_from_main_json, skip_urssaf = excluded.skip_urssaf, skip_is = excluded.skip_is, assets_json = excluded.assets_json,
         categories_json = excluded.categories_json,
         note = excluded.note, settings_json = excluded.settings_json, updated_at = datetime('now')`,
    ).run({
      company: cid(),
      year: input.year,
      month: input.month,
      revenue: input.revenue,
      revenueBasis: input.revenueBasis,
      expenses: input.expenses,
      expensesBasis: input.expensesBasis,
      expensesTvaRate: input.expensesTvaRate ?? null,
      netRemuneration: input.netRemuneration,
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
      mainToPockets: input.mainToPockets === undefined ? null : round2(input.mainToPockets),
      paidFromMainJson: input.paidFromMain && Object.keys(input.paidFromMain).length ? JSON.stringify(input.paidFromMain) : null,
      skipUrssaf: input.skipUrssaf ? 1 : 0,
      skipIs: input.skipIs ? 1 : 0,
      assetsJson: input.assets?.length ? JSON.stringify(input.assets) : null,
      categoriesJson: input.categories && Object.keys(input.categories).length ? JSON.stringify(input.categories) : null,
      note: opts.note ?? null,
      settingsJson: JSON.stringify(settings),
    });
    if (opts.lines !== undefined) {
      d.prepare("UPDATE entries SET lines_json = ? WHERE company_id = ? AND year = ? AND month = ?").run(
        opts.lines ? JSON.stringify(opts.lines) : null,
        cid(),
        input.year,
        input.month,
      );
    }
    refreshAll();
    const saved = getEntry(input.year, input.month)!;
    const changes = diffSnapshots(
      previous ? snapshotOf(previous.input, previous.note, previous.settings) : null,
      snapshotOf(saved.input, saved.note, saved.settings),
    );
    if (!previous || changes.length)
      logChange(input.year, input.month, previous ? "update" : "create", changes, previous ? resultsOf(previous) : null, resultsOf(saved));
  })();
  return getEntry(input.year, input.month)!;
}

export function deleteEntry(year: number, month: number): boolean {
  const d = getDb();
  let changed = false;
  const previous = getEntry(year, month);
  d.transaction(() => {
    changed = d.prepare("DELETE FROM entries WHERE company_id = ? AND year = ? AND month = ?").run(cid(), year, month).changes > 0;
    refreshAll();
    if (changed && previous)
      logChange(
        year,
        month,
        "delete",
        diffSnapshots(snapshotOf(previous.input, previous.note, previous.settings), null),
        resultsOf(previous),
        null,
      );
  })();
  return changed;
}

/**
 * Writes recomputed results into the denormalized columns (handy for raw SQL / CSV). All years,
 * because equipment depreciation carries a change into the following years.
 */
function refreshAll() {
  const update = getDb().prepare(
    `UPDATE entries SET
       revenue_ht = @revenueHt, revenue_ttc = @revenueTtc, expenses_ht = @expensesHt, expenses_ttc = @expensesTtc,
       tva_pocket = @tvaPocket, urssaf_pocket = @urssafPocket, is_base = @isBase, is_amount = @isAmount,
       cfe_provision = @cfeProvision, is_cfe_pocket = @isCfePocket, spendable = @spendable
     WHERE id = @id AND company_id = @company`,
  );
  for (const e of listEntries()) {
    update.run({
      company: cid(),
      id: e.id,
      revenueHt: e.revenue.ht,
      revenueTtc: e.revenue.ttc,
      expensesHt: e.expenses.ht,
      expensesTtc: e.expenses.ttc,
      tvaPocket: e.tvaPocket,
      urssafPocket: e.urssafPocket,
      isBase: e.isBase,
      isAmount: e.isAmount,
      cfeProvision: e.cfeProvision,
      isCfePocket: e.isCfePocket,
      spendable: e.spendable,
    });
  }
}
