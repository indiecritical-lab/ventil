import { cid } from "../scope";
import { getDb } from "./connection";

export type TransferPocket = "tva" | "urssaf" | "isCfe";

/** A transfer to a pocket sub-account, ticked as done (keyed by the pocket that holds the sub-account). */
export interface TransferDone {
  year: number;
  month: number;
  pocket: TransferPocket;
  amount: number;
  doneAt: string;
}

/** Transfers ticked as done for one month, or for every month when no month is given. */
export function listTransfers(year?: number, month?: number): TransferDone[] {
  const where = ["company_id = ?"];
  const args: number[] = [cid()];
  if (year !== undefined) {
    where.push("year = ?");
    args.push(year);
  }
  if (month !== undefined) {
    where.push("month = ?");
    args.push(month);
  }
  const rows = getDb()
    .prepare(`SELECT year, month, pocket, amount, done_at FROM transfers WHERE ${where.join(" AND ")} ORDER BY year, month, pocket`)
    .all(...args) as { year: number; month: number; pocket: TransferPocket; amount: number; done_at: string }[];
  return rows.map((r) => ({ year: r.year, month: r.month, pocket: r.pocket, amount: r.amount, doneAt: r.done_at }));
}

/** Ticks (with the amount sent) or unticks one month's transfer to a pocket. */
export function setTransfer(year: number, month: number, pocket: TransferPocket, done: { amount: number } | null) {
  const d = getDb();
  if (done) {
    d.prepare(
      `INSERT INTO transfers (company_id, year, month, pocket, amount) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (company_id, year, month, pocket) DO UPDATE SET amount = excluded.amount, done_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    ).run(cid(), year, month, pocket, done.amount);
  } else {
    d.prepare("DELETE FROM transfers WHERE company_id = ? AND year = ? AND month = ? AND pocket = ?").run(cid(), year, month, pocket);
  }
  return listTransfers(year, month);
}
