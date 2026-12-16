import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Encryption at rest. The whole database file is encrypted with SQLCipher (see db.ts) using a key
 * derived from the one below; the Qonto keys are sealed a second time, field by field, so they stay
 * protected in any plain export of the data.
 *
 * AES-256-GCM, a fresh 12-byte IV per value, key derived with HKDF-SHA256 from:
 *   1. VENTIL_ENCRYPTION_KEY, else
 *   2. SESSION_SECRET, else
 *   3. a random key generated once in `<data folder>/.ventil-key` (mode 600).
 * The database and its backups never contain the key. A stored value is
 * `v1.<key id>.<iv>.<tag>.<ciphertext>` (base64url); the key id (first bytes of a hash of the key)
 * says which source encrypted it, so a value still opens after VENTIL_ENCRYPTION_KEY is added
 * later, as long as the old secret is still set. A value whose key is gone cannot be read: the
 * settings then ask for the keys again.
 */

interface Key {
  id: string;
  key: Buffer;
  source: "VENTIL_ENCRYPTION_KEY" | "SESSION_SECRET" | "file";
}

const derive = (secret: string, source: Key["source"]): Key => {
  const key = Buffer.from(crypto.hkdfSync("sha256", secret, "ventil", "ventil secrets v1", 32));
  return { key, id: crypto.createHash("sha256").update(key).digest("base64url").slice(0, 8), source };
};

function keyFile(): string {
  const db = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "ventil.db");
  return process.env.VENTIL_KEY_FILE || path.join(path.dirname(db), ".ventil-key");
}

function fileKey(create: boolean): Key | null {
  const file = keyFile();
  try {
    const v = fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8").trim();
    if (v) return derive(v, "file");
  } catch {
    /* not there yet */
  }
  if (!create) return null;
  const v = crypto.randomBytes(32).toString("base64url");
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ file, v + "\n", { mode: 0o600, flag: "wx" });
  return derive(v, "file");
}

/** Keys that may open a stored value, the one used to encrypt first. */
function keys(createFile: boolean): Key[] {
  const out: Key[] = [];
  const env = process.env.VENTIL_ENCRYPTION_KEY?.trim();
  const session = process.env.SESSION_SECRET?.trim();
  if (env) out.push(derive(env, "VENTIL_ENCRYPTION_KEY"));
  if (session) out.push(derive(session, "SESSION_SECRET"));
  const f = fileKey(createFile && out.length === 0);
  if (f) out.push(f);
  return out;
}

/**
 * A key for another purpose (e.g. signing sessions), derived from the current encryption key so it
 * is never stored anywhere and never equal to a key that encrypts data.
 */
export function derivedKey(purpose: string): Buffer {
  return Buffer.from(crypto.hkdfSync("sha256", keys(true)[0].key, "", `ventil ${purpose}`, 32));
}

/**
 * Passphrases for the database file (SQLCipher), one per available key source, the current one first.
 * Older ones open a file encrypted before VENTIL_ENCRYPTION_KEY was added; the file is then re-keyed.
 */
export function databaseKeys(): string[] {
  return keys(true).map(databasePassphrase);
}

const databasePassphrase = (k: Key) => Buffer.from(crypto.hkdfSync("sha256", k.key, "", "ventil database", 32)).toString("base64url");

/**
 * The database passphrase another install derived from `secret`: its VENTIL_ENCRYPTION_KEY,
 * SESSION_SECRET or the content of its .ventil-key file (all three derive the same way). Used to read
 * a backup made there.
 */
export function databaseKeyFromSecret(secret: string): string {
  return databasePassphrase(derive(secret.trim(), "file"));
}

/** Where the key that encrypts new values comes from (for the settings and the health check). */
export function keySource(): Key["source"] {
  return keys(false)[0]?.source ?? "file";
}

export function seal(plain: string): string {
  const k = keys(true)[0];
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", k.key, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", k.id, iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export class SecretKeyMissingError extends Error {
  constructor() {
    super("The key that encrypted this value is not available (VENTIL_ENCRYPTION_KEY / SESSION_SECRET changed?)");
  }
}

/** Decrypts a value made by `seal`. Throws SecretKeyMissingError when its key is not available, or on tampering. */
export function open(sealed: string): string {
  const [v, id, iv, tag, ct] = sealed.split(".");
  if (v !== "v1" || !ct) throw new Error("not a sealed value");
  const k = keys(false).find((x) => x.id === id);
  if (!k) throw new SecretKeyMissingError();
  const d = crypto.createDecipheriv("aes-256-gcm", k.key, Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

/**
 * Re-seals with the current key a value sealed by another install whose secret is `secret` (see
 * `databaseKeyFromSecret`). Null when that secret did not seal it.
 */
export function resealFromSecret(sealed: string, secret: string): string | null {
  const [v, id, iv, tag, ct] = sealed.split(".");
  const k = derive(secret.trim(), "file");
  if (v !== "v1" || !ct || k.id !== id) return null;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", k.key, Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return seal(Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8"));
  } catch {
    return null;
  }
}

/** True when `sealed` was encrypted with another key than the current one (re-seal it on the next save). */
export function needsReseal(sealed: string): boolean {
  return sealed.split(".")[1] !== keys(false)[0]?.id;
}
