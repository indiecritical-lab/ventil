import { getDb } from "../server/db";
import { cleanIban } from "./iban";
import { cid } from "../server/scope";
import { SecretKeyMissingError, keySource, needsReseal, open, seal } from "../server/secret-box";

/**
 * Qonto API keys, one set per company, stored encrypted in `companies.qonto`. The secret never goes
 * back to the browser: the settings form only sees the login, the IBAN filter and whether a secret is set.
 * Keys are only entered in the app (Paramètres › Clés API Qonto): no environment variable is read.
 */

export interface QontoKeys {
  login: string;
  secret: string;
  /** Only import these accounts (IBANs without spaces); empty means all active accounts. */
  ibans: string[];
}

export interface QontoKeysStatus {
  login: string;
  hasSecret: boolean;
  ibans: string[];
  /** The stored keys were encrypted with a key that is no longer available. */
  unreadable: boolean;
  keySource: ReturnType<typeof keySource>;
}

// Pasted values often come with stray spaces or quotes.
const clean = (v: string | undefined | null) =>
  (v ?? "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
const parseIbans = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v : clean(v).split(",")).map((x) => cleanIban(clean(x))).filter(Boolean);

function readStored(id: number): { keys: QontoKeys | null; unreadable: boolean; sealed: string | null } {
  const row = getDb().prepare("SELECT qonto FROM companies WHERE id = ?").get(id) as { qonto: string | null } | undefined;
  if (!row?.qonto) return { keys: null, unreadable: false, sealed: null };
  try {
    const k = JSON.parse(open(row.qonto)) as QontoKeys;
    return { keys: { login: k.login, secret: k.secret, ibans: parseIbans(k.ibans) }, unreadable: false, sealed: row.qonto };
  } catch (e) {
    if (!(e instanceof SecretKeyMissingError)) console.error("[ventil] stored Qonto keys could not be decrypted");
    return { keys: null, unreadable: true, sealed: row.qonto };
  }
}

function writeStored(id: number, keys: QontoKeys | null) {
  getDb()
    .prepare("UPDATE companies SET qonto = ?, updated_at = datetime('now') WHERE id = ?")
    .run(keys ? seal(JSON.stringify(keys)) : null, id);
}

/** The company's keys, or null when it has none (the API import is then hidden). */
export function qontoKeys(id = cid()): QontoKeys | null {
  const { keys, sealed } = readStored(id);
  // Sealed with an older key source (e.g. before VENTIL_ENCRYPTION_KEY was set): seal again.
  if (keys && sealed && needsReseal(sealed)) writeStored(id, keys);
  return keys;
}

export function qontoKeysStatus(id = cid()): QontoKeysStatus {
  const { unreadable } = readStored(id);
  const keys = qontoKeys(id);
  return {
    login: keys?.login ?? "",
    hasSecret: !!keys?.secret,
    ibans: keys?.ibans ?? [],
    unreadable,
    keySource: keySource(),
  };
}

/** Saves the company's keys. An empty `secret` keeps the stored one; `clear` removes them. Returns an error message or the new status. */
export function saveQontoKeys(
  patch: { login?: string; secret?: string; ibans?: string | string[]; clear?: boolean },
  id = cid(),
): QontoKeysStatus | string {
  if (patch.clear) {
    writeStored(id, null);
    return qontoKeysStatus(id);
  }
  const current = readStored(id).keys;
  const login = clean(patch.login ?? current?.login);
  const secret = clean(patch.secret) || current?.secret || "";
  if (!login) return "login is required";
  if (!secret) return "secret key is required";
  if (login.length > 200 || secret.length > 500) return "value too long";
  const ibans = patch.ibans !== undefined ? parseIbans(patch.ibans) : (current?.ibans ?? []);
  if (ibans.some((i) => !/^[A-Z]{2}[0-9A-Z]{10,32}$/.test(i))) return "IBAN filter: comma-separated IBANs";
  writeStored(id, { login, secret, ibans });
  return qontoKeysStatus(id);
}
