import type { ChangeAction, ChangeRecord, FieldChange, LogResults } from "../../changelog";
import { cid } from "../scope";
import { getDb } from "./connection";
import type { Entry } from "./entries";

export function resultsOf(e: Entry): LogResults {
  return { tva: e.tvaPocket, urssaf: e.urssafPocket, isCfe: e.isCfePocket, spendable: e.spendable };
}

export function logChange(
  year: number,
  month: number,
  action: ChangeAction,
  changes: FieldChange[],
  before: LogResults | null,
  after: LogResults | null,
) {
  getDb()
    .prepare(
      "INSERT INTO entry_changes (company_id, year, month, action, changes_json, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .run(cid(), year, month, action, JSON.stringify(changes), before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null);
}

interface ChangeRow {
  id: number;
  year: number;
  month: number;
  action: ChangeAction;
  changes_json: string;
  before_json: string | null;
  after_json: string | null;
  created_at: string;
}

/** Recorded saves and deletes, newest first, optionally for one month. */
export function listChanges(opts: { year?: number; month?: number; limit?: number } = {}): ChangeRecord[] {
  const where: string[] = ["company_id = ?"];
  const args: number[] = [cid()];
  if (opts.year !== undefined) {
    where.push("year = ?");
    args.push(opts.year);
  }
  if (opts.month !== undefined) {
    where.push("month = ?");
    args.push(opts.month);
  }
  const rows = getDb()
    .prepare(`SELECT * FROM entry_changes WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ?`)
    .all(...args, opts.limit ?? 200) as ChangeRow[];
  return rows.map((r) => ({
    id: r.id,
    year: r.year,
    month: r.month,
    action: r.action,
    changes: JSON.parse(r.changes_json) as FieldChange[],
    before: r.before_json ? (JSON.parse(r.before_json) as LogResults) : null,
    after: r.after_json ? (JSON.parse(r.after_json) as LogResults) : null,
    at: r.created_at,
  }));
}
