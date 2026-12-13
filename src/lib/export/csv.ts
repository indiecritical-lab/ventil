import { cumulate, type HistoryRow } from "../pockets";
import { DICTS, type Lang } from "../i18n";

/** Minimal saved-month shape the CSV needs (db Entry satisfies it). */
export interface CsvEntry extends HistoryRow {
  revenue: { ht: number; tva: number; ttc: number };
  expenses: { ht: number; tva: number; ttc: number };
  netRemuneration: number;
  isAmount: number;
  cfeProvision: number;
  assetsHt?: number;
  depreciation?: number;
  note: string | null;
}

/** French Excel style: `;` separator, comma decimals, no thousands separator. */
function num(n: number): string {
  return n.toFixed(2).replace(".", ",");
}

function text(s: string): string {
  // Quote when needed and neutralise spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Builds the history CSV (UTF-8 with BOM so Excel detects the encoding). */
export function entriesToCsv(entries: CsvEntry[], lang: Lang = "en", ccaOpening = 0): string {
  const lines = [DICTS[lang].csv.join(";")];
  for (const c of cumulate(entries, ccaOpening)) {
    const e = c.row;
    lines.push(
      [
        String(e.year),
        String(e.month).padStart(2, "0"),
        num(e.revenue.ht),
        num(e.revenue.tva),
        num(e.revenue.ttc),
        num(e.expenses.ht),
        num(e.expenses.tva),
        num(e.expenses.ttc),
        num(e.netRemuneration),
        num(e.tvaPocket),
        num(e.urssafPocket),
        num(e.isBase),
        num(e.isAmount),
        num(e.cfeProvision),
        num(e.isCfePocket),
        num(e.spendable),
        num(e.urssafDebitPaid),
        num(c.tvaTotal),
        num(c.urssafSaved),
        num(c.urssafDebitsPaid),
        num(c.urssafBuffer),
        num(c.isCfeTotal),
        num(c.profitYtd),
        num(e.ccaIn ?? 0),
        num(e.ccaOut ?? 0),
        num(c.ccaBalance),
        num(e.assetsHt ?? 0),
        num(e.depreciation ?? 0),
        num(e.tvaPaid ?? 0),
        num(e.isCfePaid ?? 0),
        text(e.note ?? ""),
      ].join(";"),
    );
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}
