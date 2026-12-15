/**
 * Read-only Qonto Business API client, authenticated with an API key (`Authorization: login:secret`).
 * It only calls GET /v2/organization (accounts and balances), GET /v2/transactions and GET /v2/statements. The secret is
 * only ever sent to the Qonto API host: never logged, returned or put in an error.
 */

import { createHash } from "node:crypto";
import { markOwnTransfers, norm, parisDate, type BankTx } from "./transactions";
import { cleanIban } from "./iban";
import { qontoKeys } from "./qonto-keys";
import { cid } from "../server/scope";

const QONTO_API = "https://thirdparty.qonto.com";

interface Config {
  /** Company the keys belong to, for the cache and the cooldowns. */
  key: string;
  base: string;
  auth: string;
  ibans: string[];
}

/** The current company's client settings. Cache entries and cooldowns are keyed per company and key pair. */
function config(): Config | null {
  const k = qontoKeys();
  if (!k) return null;
  return {
    // New keys (fixed login or secret) start with a fresh cache and no cooldown.
    key: `c${cid()}-${createHash("sha256").update(`${k.login}:${k.secret}`).digest("hex").slice(0, 8)}`,
    base: QONTO_API,
    auth: `${k.login}:${k.secret}`,
    ibans: k.ibans,
  };
}

export function qontoEnabled(): boolean {
  return config() !== null;
}

export class QontoError extends Error {
  constructor(
    public code: "auth" | "rate" | "unavailable" | "bad_response" | "bad_request",
    public status?: number,
    /** What Qonto said (its error codes and details, never our request or key), e.g. "sort_invalid /sort_by: ...". */
    public detail?: string,
    public path?: string,
  ) {
    super(`Qonto API error: ${code}${status ? ` (${status})` : ""}${path ? ` on ${path}` : ""}${detail ? `: ${detail}` : ""}`);
  }
}

/** Qonto's error body ({ errors: [{ code, detail, source: { pointer } }] }) as one short line. */
export function qontoErrorDetail(body: string): string | undefined {
  try {
    const j = JSON.parse(body) as { errors?: { code?: string; detail?: string; source?: { pointer?: string } }[]; message?: string };
    const parts = (j.errors ?? []).map((e) => [e.code, e.source?.pointer, e.detail].filter(Boolean).join(" ")).filter(Boolean);
    const out = parts.length ? parts.join("; ") : j.message;
    return out ? out.slice(0, 300) : undefined;
  } catch {
    return body ? body.replace(/\s+/g, " ").slice(0, 200) : undefined;
  }
}

// Call budget. Qonto allows about 15 requests a second per organization, shared with every other app,
// and throttles an IP after 200 failed authentications in an hour. So the organization is cached for a
// few minutes, identical calls in flight are shared, and a 429, 401 or 403 pauses calls for a while.

const ORG_TTL = 3 * 60_000;
const ORG_REFRESH_MIN = 15_000;
const MONTH_TTL = 2 * 60_000;
const RATE_COOLDOWN = 60_000;
const AUTH_COOLDOWN = 5 * 60_000;

const cache = new Map<string, { at: number; value: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
/** Per company: no call before this time after a 429 or a 401/403. */
const blocked = new Map<string, { until: number; code: "rate" | "auth" }>();
const calls: number[] = [];

/** Qonto requests made in the last `ms` milliseconds (for logs and the health check). */
export function recentCalls(ms = 10 * 60_000): number {
  const since = Date.now() - ms;
  return calls.filter((t) => t >= since).length;
}

/** Runs `fn` at most once per `ttl` per key, sharing a call already in flight. */
async function cached<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as T;
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = fn()
    .then((value) => {
      cache.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Test hook: forget the cache and any cooldown. */
export function resetQontoCache() {
  cache.clear();
  inflight.clear();
  blocked.clear();
  calls.length = 0;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get<T>(cfg: Config, path: string, params: [string, string][] = [], opts: { pauseOnDenied?: boolean } = {}): Promise<T> {
  const b = blocked.get(cfg.key);
  if (b && Date.now() < b.until) throw new QontoError(b.code);
  const url = new URL(cfg.base + path);
  for (const [k, v] of params) url.searchParams.append(k, v);
  const headers: Record<string, string> = { Authorization: cfg.auth, Accept: "application/json" };
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    calls.push(Date.now());
    while (calls.length && calls[0] < Date.now() - 3_600_000) calls.shift();
    try {
      res = await fetch(url, { method: "GET", headers, cache: "no-store", signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new QontoError("unavailable");
    }
    // Path and status only: never the query, the headers or the key.
    console.log(`[qonto] GET ${path} -> ${res.status} (${recentCalls()} calls in the last 10 min)`);
    if (res.status === 429 && attempt < 2) {
      // Exponential backoff with jitter, as Qonto recommends (no Retry-After header).
      await sleep(1000 * 2 ** attempt + Math.random() * 500);
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      // A 403 on an optional call (a scope the key lacks) must not pause the other calls.
      if (res.status === 401 || opts.pauseOnDenied !== false) blocked.set(cfg.key, { until: Date.now() + AUTH_COOLDOWN, code: "auth" });
      throw new QontoError("auth", res.status, qontoErrorDetail(await res.text().catch(() => "")), path);
    }
    if (res.status === 429) {
      blocked.set(cfg.key, { until: Date.now() + RATE_COOLDOWN, code: "rate" });
      throw new QontoError("rate", res.status);
    }
    if (!res.ok) {
      const detail = qontoErrorDetail(await res.text().catch(() => ""));
      throw new QontoError(res.status === 400 || res.status === 422 ? "bad_request" : "unavailable", res.status, detail, path);
    }
    try {
      return (await res.json()) as T;
    } catch {
      throw new QontoError("bad_response", res.status);
    }
  }
}

type QOrganization = { organization: { legal_name?: string; name?: string; bank_accounts: QBankAccount[] } };

/** /v2/organization, cached for a few minutes; `fresh` asks for a reading at most 15 seconds old. */
function organization(cfg: Config, fresh = false): Promise<QOrganization> {
  return cached(`${cfg.key}:org`, fresh ? ORG_REFRESH_MIN : ORG_TTL, () => get<QOrganization>(cfg, "/v2/organization"));
}

interface QBankAccount {
  id: string;
  iban: string | null;
  name: string | null;
  status: string;
  is_external_account?: boolean;
  /** Qonto marks the organization's main account. */
  main?: boolean;
  balance?: number;
  balance_cents?: number;
}

interface QCounterparty {
  counterparty_account_number?: string | null;
}

interface QTransaction {
  id: string;
  transaction_id?: string;
  amount: number;
  side: "credit" | "debit";
  operation_type: string | null;
  status: string;
  label: string | null;
  clean_counterparty_name?: string | null;
  settled_at: string | null;
  emitted_at: string;
  note: string | null;
  reference: string | null;
  vat_amount: number | null;
  vat_rate?: number | null;
  vat_details?: { items?: { amount: number }[] } | null;
  category?: string | null;
  cashflow_category?: { name: string } | null;
  cashflow_subcategory?: { name: string } | null;
  transfer?: QCounterparty | null;
  income?: QCounterparty | null;
  swift_income?: QCounterparty | null;
  direct_debit?: QCounterparty | null;
  attachment_ids?: string[] | null;
  attachment_lost?: boolean | null;
  attachment_required?: boolean | null;
  attachments?: (QAttachment | null)[] | null;
}

interface QAttachment {
  id: string;
  file_name: string | null;
  file_size: string | number | null;
  file_content_type: string | null;
  url: string | null;
}

/** A receipt's download link, valid about 30 minutes after the listing (server only, never sent to the browser). */
export interface QontoFile {
  url: string;
  name: string;
  type: string;
}

interface QPage {
  transactions: QTransaction[];
  meta: { next_page: number | null };
}

export interface QontoMonth {
  accounts: { id: string; name: string }[];
  transactions: BankTx[];
  /** Server only: receipt download links by attachment id. */
  files: Record<string, QontoFile>;
  /** Server only: Qonto's short transaction_id -> id, to match CSV lines. */
  refs: Record<string, string>;
  /** The month is not over: transactions up to this day (YYYY-MM-DD, Paris), none after. */
  until?: string;
}

/** Completed transactions settled during the month (Europe/Paris dates), all active accounts. */
export async function fetchMonth(year: number, month: number): Promise<QontoMonth> {
  const cfg = config();
  if (!cfg) throw new Error("Qonto is not configured");
  return cached(`${cfg.key}:month:${year}-${month}`, MONTH_TTL, () => loadMonth(cfg, year, month));
}

async function loadMonth(cfg: Config, year: number, month: number): Promise<QontoMonth> {
  const org = await organization(cfg);
  const allAccounts = org.organization?.bank_accounts ?? [];
  const ownIbans = new Set(allAccounts.map((a) => cleanIban(a.iban)).filter(Boolean));
  const orgName = norm(org.organization?.legal_name || org.organization?.name)
    .replace(/\b(sarl|sas|sasu|eurl|sa)\b/g, "")
    .trim();
  const accounts = allAccounts.filter(
    (a) => a.status === "active" && !a.is_external_account && (!cfg.ibans.length || cfg.ibans.includes(cleanIban(a.iban))),
  );

  // Ask one extra day on each side in UTC, then keep what falls in the month in Paris time.
  // Qonto refuses dates in the future: a month in progress is read up to now.
  const now = Date.now();
  const fromMs = Date.UTC(year, month - 1, 1) - 86_400_000;
  const from = new Date(fromMs).toISOString();
  const to = new Date(Math.min(Date.UTC(year, month, 1) + 86_400_000, now - 60_000)).toISOString();
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  const today = parisDate(new Date(now).toISOString());
  const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const until = today < nextMonth ? today : undefined;
  const accountList = accounts.map((a) => ({ id: a.id, name: a.name ?? a.iban ?? a.id }));
  // Nothing can be settled yet in a month that has not started.
  if (fromMs >= now - 60_000) return { accounts: accountList, transactions: [], files: {}, refs: {}, until };

  const out: BankTx[] = [];
  const files: Record<string, QontoFile> = {};
  const refs: Record<string, string> = {};
  for (const acc of accounts) {
    for (let page = 1; page <= 50; page++) {
      const data = await get<QPage>(cfg, "/v2/transactions", [
        ["bank_account_id", acc.id],
        ["settled_at_from", from],
        ["settled_at_to", to],
        ["status[]", "completed"],
        ["includes[]", "vat_details"],
        ["includes[]", "attachments"],
        ["sort_by", "settled_at:asc"],
        ["per_page", "100"],
        ["page", String(page)],
      ]);
      for (const t of data.transactions ?? []) {
        const date = parisDate(t.settled_at ?? t.emitted_at);
        if (!date.startsWith(prefix)) continue;
        const tx = toBankTx(t, accounts.length > 1 ? (acc.name ?? acc.iban) : null, ownIbans, orgName);
        // Which account is the main one: Qonto's flag, else the only account imported.
        const isMain = typeof acc.main === "boolean" ? acc.main : accounts.length === 1 ? true : undefined;
        out.push(isMain === undefined ? tx : { ...tx, mainAccount: isMain });
        if (t.transaction_id) refs[t.transaction_id] = t.id;
        for (const a of t.attachments ?? []) {
          if (a?.id && a.url) files[a.id] = { url: a.url, name: a.file_name || a.id, type: a.file_content_type || "" };
        }
      }
      if (!data.meta?.next_page) break;
    }
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return { accounts: accountList, transactions: markOwnTransfers(out), files, refs, until };
}

export interface QontoAccountBalance {
  id: string;
  name: string;
  /** Booked balance in euros. */
  balance: number;
}

/** The organization's legal name (to test new keys; shares the organization cache, so new keys make one call). */
export async function fetchOrganizationName(): Promise<string> {
  const cfg = config();
  if (!cfg) throw new Error("Qonto is not configured");
  const org = await organization(cfg);
  return org.organization?.legal_name || org.organization?.name || "";
}

/** Active accounts of the organization with their balance (all of them: pockets are sub-accounts). */
export async function fetchBalances(opts: { fresh?: boolean } = {}): Promise<QontoAccountBalance[]> {
  const cfg = config();
  if (!cfg) throw new Error("Qonto is not configured");
  const org = await organization(cfg, opts.fresh);
  return (org.organization?.bank_accounts ?? [])
    .filter((a) => a.status === "active" && !a.is_external_account)
    .map((a) => ({
      id: a.id,
      name: a.name ?? a.iban ?? a.id,
      balance: typeof a.balance === "number" ? a.balance : (a.balance_cents ?? 0) / 100,
    }));
}

export interface QontoStatement {
  id: string;
  /** Account name (or IBAN), and whether it is the main account. */
  account: string;
  main: boolean;
  fileName: string;
  /** Download link, valid 30 minutes. */
  url: string;
}

/**
 * Qonto's official statements (relevés) of one month, one per account (GET /v2/statements, period
 * MM-YYYY). Limited to the company's IBAN filter when set. A month not over yet has none.
 */
export async function fetchStatements(year: number, month: number): Promise<QontoStatement[]> {
  const cfg = config();
  if (!cfg) throw new Error("Qonto is not configured");
  const org = await organization(cfg);
  const accounts = new Map((org.organization?.bank_accounts ?? []).map((a) => [a.id, a]));
  const period = `${String(month).padStart(2, "0")}-${year}`;
  const params: [string, string][] = [
    ["period_from", period],
    ["period_to", period],
    ["per_page", "100"],
  ];
  for (const iban of cfg.ibans) params.push(["ibans[]", iban]);
  type Q = { statements: { id: string; bank_account_id: string; period: string; file: { file_name: string; file_url: string } }[] };
  const res = await cached(`${cfg.key}:statements:${period}`, MONTH_TTL, () =>
    get<Q>(cfg, "/v2/statements", params, { pauseOnDenied: false }),
  );
  return (res.statements ?? [])
    .filter((st) => st.period === period && st.file?.file_url)
    .map((st) => {
      const a = accounts.get(st.bank_account_id);
      return { id: st.id, account: a?.name ?? a?.iban ?? "", main: !!a?.main, fileName: st.file.file_name, url: st.file.file_url };
    });
}

function toBankTx(t: QTransaction, account: string | null, ownIbans: Set<string>, orgName: string): BankTx {
  const cp = t.transfer ?? t.income ?? t.swift_income ?? t.direct_debit;
  const cpIban = cleanIban(cp?.counterparty_account_number);
  const counterparty = t.clean_counterparty_name || t.label || "—";
  const items = t.vat_details?.items;
  const vat =
    t.vat_amount !== null && t.vat_amount !== undefined
      ? Math.abs(t.vat_amount)
      : items?.length
        ? Math.abs(items.reduce((s, i) => s + (i.amount ?? 0), 0))
        : null;
  const cat = t.cashflow_category?.name
    ? [t.cashflow_category.name, t.cashflow_subcategory?.name].filter(Boolean).join(" / ")
    : (t.category ?? null);
  const sameName = orgName.length > 2 && norm(counterparty).includes(orgName);
  const ids = t.attachment_ids?.length ? t.attachment_ids : (t.attachments ?? []).flatMap((a) => (a?.id ? [a.id] : []));
  const meta = new Map((t.attachments ?? []).flatMap((a) => (a?.id ? [[a.id, a] as const] : [])));
  return {
    id: t.id,
    date: parisDate(t.settled_at ?? t.emitted_at),
    side: t.side,
    amount: Math.abs(t.amount),
    counterparty,
    category: cat,
    method: t.operation_type,
    vatAmount: vat,
    note: t.note,
    reference: t.reference,
    account,
    ownAccount:
      (cpIban !== "" && ownIbans.has(cpIban)) ||
      ((t.operation_type === "transfer" || t.operation_type === "income") && sameName) ||
      undefined,
    ...(ids.length
      ? { receipts: ids.map((id) => ({ id, name: meta.get(id)?.file_name || id, type: meta.get(id)?.file_content_type || "" })) }
      : {}),
    ...(t.attachment_lost ? { receiptLost: true } : {}),
  };
}
