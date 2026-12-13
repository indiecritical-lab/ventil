import { getDb } from "./db";
import { cid } from "./scope";
import { round2 } from "../money";

/**
 * Invoices sent and not necessarily paid. They never change a month's figures; unpaid ones feed the
 * cash forecast on their due date.
 */

export interface Invoice {
  id: number;
  client: string;
  number: string | null;
  /** Amount TTC the client will pay. */
  amountTtc: number;
  /** YYYY-MM-DD. */
  issuedOn: string | null;
  /** YYYY-MM-DD: when the money is expected. */
  dueOn: string;
  /** YYYY-MM-DD when collected, else null (still to collect). */
  paidOn: string | null;
  note: string | null;
}

export type InvoiceInput = Omit<Invoice, "id">;

interface Row {
  id: number;
  client: string;
  number: string | null;
  amount_ttc: number;
  issued_on: string | null;
  due_on: string;
  paid_on: string | null;
  note: string | null;
}

const fromRow = (r: Row): Invoice => ({
  id: r.id,
  client: r.client,
  number: r.number,
  amountTtc: r.amount_ttc,
  issuedOn: r.issued_on,
  dueOn: r.due_on,
  paidOn: r.paid_on,
  note: r.note,
});

/** All invoices: unpaid first by due date, then paid ones, most recent first. */
export function listInvoices(): Invoice[] {
  const rows = getDb()
    .prepare(
      "SELECT * FROM invoices WHERE company_id = ? ORDER BY paid_on IS NOT NULL, CASE WHEN paid_on IS NULL THEN due_on END, paid_on DESC, id",
    )
    .all(cid()) as Row[];
  return rows.map(fromRow);
}

const params = (i: InvoiceInput) => ({
  client: i.client,
  number: i.number,
  amountTtc: round2(i.amountTtc),
  issuedOn: i.issuedOn,
  dueOn: i.dueOn,
  paidOn: i.paidOn,
  note: i.note,
});

export function addInvoice(i: InvoiceInput): Invoice {
  const r = getDb()
    .prepare(
      `INSERT INTO invoices (company_id, client, number, amount_ttc, issued_on, due_on, paid_on, note)
       VALUES (@company, @client, @number, @amountTtc, @issuedOn, @dueOn, @paidOn, @note)`,
    )
    .run({ ...params(i), company: cid() });
  return listInvoices().find((x) => x.id === Number(r.lastInsertRowid))!;
}

/** Replaces an invoice's fields. Returns false when it does not exist. */
export function updateInvoice(id: number, i: InvoiceInput): boolean {
  return (
    getDb()
      .prepare(
        `UPDATE invoices SET client = @client, number = @number, amount_ttc = @amountTtc, issued_on = @issuedOn,
           due_on = @dueOn, paid_on = @paidOn, note = @note, updated_at = datetime('now') WHERE id = @id AND company_id = @company`,
      )
      .run({ ...params(i), id, company: cid() }).changes > 0
  );
}

export function deleteInvoice(id: number): boolean {
  return getDb().prepare("DELETE FROM invoices WHERE id = ? AND company_id = ?").run(id, cid()).changes > 0;
}
