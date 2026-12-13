import fs from "node:fs";
import path from "node:path";

/**
 * Revoked sessions, kept in a small file in the data folder so the proxy and the API routes (which may
 * not share module state) and a restart all see the same list:
 *  - `revoked`: nonces of tokens signed out one by one, kept until the token would have expired;
 *  - `notBefore`: "sign out everywhere": every token issued at or before this time (unix seconds) is refused.
 */

export interface SessionState {
  notBefore: number;
  revoked: Record<string, number>;
}

/** At most this many single sign-outs are remembered (the oldest expiring first are dropped). */
const MAX_REVOKED = 1000;

function stateFile(): string {
  if (process.env.VENTIL_SESSIONS_FILE) return process.env.VENTIL_SESSIONS_FILE;
  const db = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "ventil.db");
  return path.join(path.dirname(db), ".ventil-sessions.json");
}

const EMPTY: SessionState = { notBefore: 0, revoked: {} };
let cache: { file: string; mtimeMs: number; size: number; state: SessionState } | null = null;

/** The current state, read again only when the file changed. */
function sessionState(): SessionState {
  const file = stateFile();
  // Stat and read through one descriptor, so the state read is the one the cache key describes.
  let fd: number;
  try {
    fd = fs.openSync(/*turbopackIgnore: true*/ file, "r");
  } catch {
    return EMPTY;
  }
  try {
    const st = fs.fstatSync(fd);
    if (cache && cache.file === file && cache.mtimeMs === st.mtimeMs && cache.size === st.size) return cache.state;
    let state = EMPTY;
    try {
      const raw = JSON.parse(fs.readFileSync(fd, "utf8")) as Partial<SessionState>;
      state = {
        notBefore: Number.isFinite(raw.notBefore) ? Number(raw.notBefore) : 0,
        revoked: raw.revoked && typeof raw.revoked === "object" ? raw.revoked : {},
      };
    } catch {
      // A damaged file must not lock the owner out: treat it as empty.
    }
    cache = { file, mtimeMs: st.mtimeMs, size: st.size, state };
    return state;
  } finally {
    fs.closeSync(fd);
  }
}

function save(state: SessionState) {
  const file = stateFile();
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(/*turbopackIgnore: true*/ tmp, file);
  cache = null;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Signs out one token (by its nonce) until it would have expired anyway. */
export function revokeSession(nonce: string, expires: number) {
  const now = nowSeconds();
  const entries = Object.entries(sessionState().revoked).filter(([, exp]) => exp > now);
  entries.push([nonce, expires]);
  entries.sort((a, b) => b[1] - a[1]);
  save({ notBefore: sessionState().notBefore, revoked: Object.fromEntries(entries.slice(0, MAX_REVOKED)) });
}

/** Signs out every session issued until now, on every device. */
export function revokeAllSessions() {
  save({ notBefore: nowSeconds(), revoked: {} });
}

/** Whether a token with this nonce, issued at `issuedAt` (unix seconds), has been signed out. */
export function isRevoked(nonce: string, issuedAt: number): boolean {
  const s = sessionState();
  return issuedAt <= s.notBefore || Object.hasOwn(s.revoked, nonce);
}
