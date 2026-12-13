import { derivedKey } from "./secret-box";
import { isRevoked } from "./sessions";

// Session helpers shared by the proxy and the auth API routes.

export const SESSION_COOKIE = "ventil_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
/** Marks a browser that has signed in before (see login-brake.ts). Not a session: it opens nothing. */
export const DEVICE_COOKIE = "ventil_device";
export const DEVICE_MAX_AGE_SECONDS = 60 * 60 * 24 * 400;

const encoder = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** True when APP_PASSWORD is set; when it is empty the app is open (local dev). */
export function authEnabled(): boolean {
  return (process.env.APP_PASSWORD ?? "").length > 0;
}

/**
 * Signing key: SESSION_SECRET, or else a key derived from the encryption key, combined with the
 * password so that changing it signs every session out. Never the password alone: a leaked cookie
 * would then let anyone brute-force the password offline.
 */
function signingSecret(): Uint8Array {
  const secret = process.env.SESSION_SECRET?.trim();
  const password = process.env.APP_PASSWORD ?? "";
  if (secret) return encoder.encode(`${secret}:${password}`);
  return new Uint8Array(Buffer.concat([derivedKey("session"), Buffer.from(`:${password}`)]));
}

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", signingSecret() as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));
}

/** Constant-time string comparison (compares SHA-256 digests of both sides). */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function checkPassword(candidate: string): Promise<boolean> {
  return safeEqual(candidate, process.env.APP_PASSWORD ?? "");
}

/** Token format: "<expiresAtUnixSeconds>.<nonce>.<hmac>" */
export async function createSessionToken(): Promise<string> {
  const expires = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;
  const nonce = toHex(crypto.getRandomValues(new Uint8Array(12)).buffer);
  const payload = `${expires}.${nonce}`;
  return `${payload}.${await hmac(payload)}`;
}

/** A correctly signed, unexpired token's nonce and expiry (revoked or not), else null. */
export async function readSessionToken(token: string | undefined): Promise<{ nonce: string; expires: number } | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [expires, nonce, sig] = parts;
  const exp = Number(expires);
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return null;
  if (!(await safeEqual(sig, await hmac(`${expires}.${nonce}`)))) return null;
  return { nonce, expires: exp };
}

/** True for a signed, unexpired token that was not signed out (one by one or everywhere). */
export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  const t = await readSessionToken(token);
  return !!t && !isRevoked(t.nonce, t.expires - SESSION_MAX_AGE_SECONDS);
}

/** Device cookie: "<random id>.<hmac>". */
export async function createDeviceToken(): Promise<string> {
  const id = toHex(crypto.getRandomValues(new Uint8Array(12)).buffer);
  return `${id}.${await hmac(`device:${id}`)}`;
}

/** The device id of a correctly signed device cookie, else null. */
export async function readDeviceToken(token: string | undefined): Promise<string | null> {
  const m = /^([0-9a-f]{24})\.([0-9a-f]{64})$/.exec(token ?? "");
  if (!m) return null;
  return (await safeEqual(m[2], await hmac(`device:${m[1]}`))) ? m[1] : null;
}

/**
 * Whether to set the Secure flag on the cookie. COOKIE_SECURE=true/false
 * forces it; otherwise it follows the request scheme, honouring
 * X-Forwarded-Proto from a reverse proxy that terminates TLS.
 */
export function cookieSecure(req: Request): boolean {
  const forced = process.env.COOKIE_SECURE?.toLowerCase();
  if (forced === "true") return true;
  if (forced === "false") return false;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto) return proto === "https";
  return new URL(req.url).protocol === "https:";
}

/** Only allow same-site relative redirects after login (no open redirect). */
export function safeNextPath(next: string | null | undefined): string {
  // Browsers drop tabs and newlines from URLs and read "\\" as "/", so "/<tab>/evil.site" would leave the
  // site: refuse any control character or backslash, then make sure the path stays on this origin.
  if (!next || !next.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(next)) return "/";
  const base = "http://ventil.invalid";
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return "/";
  }
  if (url.origin !== base || next.startsWith("//")) return "/";
  const path = url.pathname + url.search + url.hash;
  if (path.startsWith("/login") || path.startsWith("/api/auth")) return "/";
  return path;
}
