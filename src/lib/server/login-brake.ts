/**
 * Brute-force brake for the login form, in memory.
 *
 * Every attempt is counted the moment it arrives, before the password is checked (there is no `await`
 * between the check and the count), so a burst of parallel requests cannot slip past the limit. A
 * successful login clears its own count.
 *
 * Limits per 15 minutes:
 *  - 10 attempts per client address;
 *  - 30 attempts across all addresses, because without a reverse proxy a client can make up its own
 *    X-Forwarded-For address;
 *  - a browser that has already signed in once carries a signed device cookie: it gets its own 10
 *    attempts and is not held by the global limit, so a stranger hammering the form cannot lock the
 *    owner out of their own devices.
 */

export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_PER_CLIENT = 10;
export const MAX_TOTAL = 30;

const buckets = new Map<string, { count: number; first: number }>();

const keyOf = (ip: string, device: string | null) => (device ? `d:${device}` : `ip:${ip}`);

function prune(now: number) {
  for (const [k, e] of buckets) if (now - e.first > WINDOW_MS) buckets.delete(k);
}

/** Counts an attempt and says whether it may go ahead. */
export function acquireAttempt(ip: string, device: string | null, now = Date.now()): boolean {
  prune(now);
  const key = keyOf(ip, device);
  const entry = buckets.get(key);
  if ((entry?.count ?? 0) >= MAX_PER_CLIENT) return false;
  if (!device) {
    let total = 0;
    for (const [k, e] of buckets) if (k.startsWith("ip:")) total += e.count;
    if (total >= MAX_TOTAL) return false;
  }
  if (entry) entry.count++;
  else buckets.set(key, { count: 1, first: now });
  return true;
}

/** Forgets the attempts of a client that just signed in. */
export function attemptSucceeded(ip: string, device: string | null) {
  buckets.delete(keyOf(ip, device));
}

/** Test hook. */
export function resetLoginBrake() {
  buckets.clear();
}
