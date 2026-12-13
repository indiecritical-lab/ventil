import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  SESSION_MAX_AGE_SECONDS,
  createDeviceToken,
  createSessionToken,
  readDeviceToken,
  readSessionToken,
  safeNextPath,
  verifySessionToken,
} from "./auth";
import { revokeAllSessions, revokeSession } from "./sessions";
import { MAX_PER_CLIENT, MAX_TOTAL, WINDOW_MS, acquireAttempt, attemptSucceeded, resetLoginBrake } from "./login-brake";

const env = { ...process.env };
let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ventil-auth-"));
  process.env.VENTIL_SESSIONS_FILE = path.join(dir, "sessions.json");
  process.env.SESSION_SECRET = "test secret";
  process.env.APP_PASSWORD = "a long passphrase";
  resetLoginBrake();
});
afterEach(() => {
  process.env = { ...env };
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("session tokens", () => {
  it("are not signed with the password alone", async () => {
    delete process.env.SESSION_SECRET;
    process.env.APP_PASSWORD = "1234";
    const token = await createSessionToken();
    expect(await verifySessionToken(token)).toBe(true);
    const [expires, nonce, sig] = token.split(".");
    const guess = createHmac("sha256", "ventil:1234").update(`${expires}.${nonce}`).digest("hex");
    expect(sig).not.toBe(guess);
  });

  it("stop working when the password changes", async () => {
    process.env.APP_PASSWORD = "first password";
    const token = await createSessionToken();
    process.env.APP_PASSWORD = "second password";
    expect(await verifySessionToken(token)).toBe(false);
  });

  it("reject a tampered expiry", async () => {
    process.env.APP_PASSWORD = "a long passphrase";
    const [, nonce, sig] = (await createSessionToken()).split(".");
    expect(await verifySessionToken(`9999999999.${nonce}.${sig}`)).toBe(false);
  });
});

describe("sign-out", () => {
  it("revokes the signed-out token only", async () => {
    const a = await createSessionToken();
    const b = await createSessionToken();
    const t = (await readSessionToken(a))!;
    revokeSession(t.nonce, t.expires);
    expect(await verifySessionToken(a)).toBe(false);
    expect(await verifySessionToken(b)).toBe(true);
  });

  it("everywhere revokes every token issued so far, not later ones", async () => {
    const before = await createSessionToken();
    revokeAllSessions();
    expect(await verifySessionToken(before)).toBe(false);
    // A token issued in a later second still works.
    const later = (await createSessionToken()).split(".");
    const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS + 2;
    const sig = createHmac("sha256", "test secret:a long passphrase").update(`${exp}.${later[1]}`).digest("hex");
    expect(await verifySessionToken(`${exp}.${later[1]}.${sig}`)).toBe(true);
  });

  it("ignores a damaged state file instead of locking everyone out", async () => {
    fs.writeFileSync(process.env.VENTIL_SESSIONS_FILE!, "{not json");
    expect(await verifySessionToken(await createSessionToken())).toBe(true);
  });
});

describe("device cookie", () => {
  it("round-trips and rejects forgeries", async () => {
    const d = await createDeviceToken();
    expect(await readDeviceToken(d)).toBe(d.split(".")[0]);
    expect(await readDeviceToken(`${"0".repeat(24)}.${d.split(".")[1]}`)).toBeNull();
    expect(await readDeviceToken(await createSessionToken())).toBeNull();
    expect(await readDeviceToken(undefined)).toBeNull();
  });
});

describe("safeNextPath", () => {
  it.each([
    ["/plan?year=2026", "/plan?year=2026"],
    ["/", "/"],
    ["//evil.site", "/"],
    ["/\\evil.site", "/"],
    ["/\t/evil.site", "/"],
    ["/\n/evil.site", "/"],
    ["/\r/evil.site", "/"],
    ["https://evil.site", "/"],
    ["/login?next=/x", "/"],
    ["/api/auth/logout", "/"],
    ["/%2F%2Fevil.site", "/%2F%2Fevil.site"],
    [null, "/"],
  ])("%j -> %j", (input, out) => {
    expect(safeNextPath(input)).toBe(out);
  });
});

describe("login brake", () => {
  it("counts attempts as they arrive, so a burst stops at the limit", () => {
    const allowed = Array.from({ length: 50 }, () => acquireAttempt("1.2.3.4", null)).filter(Boolean).length;
    expect(allowed).toBe(MAX_PER_CLIENT);
  });

  it("caps all addresses together", () => {
    let allowed = 0;
    for (let i = 0; i < 100; i++) if (acquireAttempt(`10.0.0.${i}`, null)) allowed++;
    expect(allowed).toBe(MAX_TOTAL);
  });

  it("lets a known device in while strangers hold the global limit", () => {
    for (let i = 0; i < 100; i++) acquireAttempt(`10.0.0.${i}`, null);
    expect(acquireAttempt("10.0.0.200", null)).toBe(false);
    expect(acquireAttempt("10.0.0.200", "device-a")).toBe(true);
    const more = Array.from({ length: 20 }, () => acquireAttempt("10.0.0.200", "device-a")).filter(Boolean).length;
    expect(more).toBe(MAX_PER_CLIENT - 1);
  });

  it("clears on success and after the window", () => {
    for (let i = 0; i < MAX_PER_CLIENT; i++) acquireAttempt("5.5.5.5", null, 0);
    expect(acquireAttempt("5.5.5.5", null, 1)).toBe(false);
    expect(acquireAttempt("5.5.5.5", null, WINDOW_MS + 1)).toBe(true);
    attemptSucceeded("5.5.5.5", null);
    expect(acquireAttempt("5.5.5.5", null, WINDOW_MS + 2)).toBe(true);
  });
});
