import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "../server/db";
import { qontoKeysStatus, saveQontoKeys } from "./qonto-keys";
import { QontoError, fetchBalances, fetchMonth, qontoEnabled, qontoErrorDetail, recentCalls, resetQontoCache } from "./qonto";

const org = { organization: { name: "Acme", bank_accounts: [{ id: "a", name: "TVA", iban: "FR1", status: "active", balance: 200 }] } };

function stub(statuses: number[]) {
  const fn = vi.fn(async (url: URL | string) => {
    const status = statuses.length > 1 ? statuses.shift()! : statuses[0];
    const body = String(url).includes("/v2/transactions") ? { transactions: [], meta: { next_page: null } } : org;
    return new Response(JSON.stringify(body), { status });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => {
  closeDb();
  getDb(":memory:");
  resetQontoCache();
  saveQontoKeys({ login: "login", secret: "secret" });
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  closeDb();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Qonto call budget", () => {
  it("serves balances from the cache and shares a call in flight", async () => {
    const fn = stub([200]);
    await Promise.all([fetchBalances(), fetchBalances()]);
    await fetchBalances();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(recentCalls()).toBe(1);
  });

  it("reuses the cached organization for the import, and caches the month", async () => {
    const fn = stub([200]);
    await fetchBalances();
    await fetchMonth(2026, 11);
    await fetchMonth(2026, 11);
    // 1 organization + 1 transactions page for the one account.
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("a refresh still waits 15 seconds between real calls", async () => {
    const fn = stub([200]);
    await fetchBalances();
    await fetchBalances({ fresh: true });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("stops calling for a while after a 401", async () => {
    const fn = stub([401]);
    await expect(fetchBalances()).rejects.toMatchObject({ code: "auth" });
    await expect(fetchBalances()).rejects.toBeInstanceOf(QontoError);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries a 429 with backoff, then cools down", async () => {
    vi.useFakeTimers();
    const fn = stub([429]);
    const p = fetchBalances().catch((e) => e);
    await vi.runAllTimersAsync();
    expect(await p).toMatchObject({ code: "rate" });
    expect(fn).toHaveBeenCalledTimes(3);
    await expect(fetchBalances()).rejects.toMatchObject({ code: "rate" });
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("succeeds when the retry gets through", async () => {
    vi.useFakeTimers();
    const fn = stub([429, 200]);
    const p = fetchBalances();
    await vi.runAllTimersAsync();
    expect((await p)[0]).toMatchObject({ id: "a", balance: 200 });
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("Qonto errors", () => {
  it("reads Qonto's error body into one line", () => {
    expect(
      qontoErrorDetail('{"errors":[{"code":"sort_invalid","detail":"sort_by Sort field is invalid","source":{"pointer":"/sort_by"}}]}'),
    ).toBe("sort_invalid /sort_by sort_by Sort field is invalid");
    expect(qontoErrorDetail('{"errors":[{"code":"bad_request","detail":"Authorization field missing"}]}')).toBe(
      "bad_request Authorization field missing",
    );
    expect(qontoErrorDetail("")).toBeUndefined();
  });

  it("puts the path and Qonto's reason of a 400 in the error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response('{"errors":[{"code":"date_invalid","detail":"bad date","source":{"pointer":"/settled_at_from"}}]}', { status: 400 }),
      ),
    );
    const err = (await fetchBalances().catch((e) => e)) as QontoError;
    expect(err.code).toBe("bad_request");
    expect(err.message).toBe("Qonto API error: bad_request (400) on /v2/organization: date_invalid /settled_at_from bad date");
  });

  it("ignores quotes pasted around the keys", async () => {
    saveQontoKeys({ login: ' "acme-1234" ', secret: "'s3cret'" });
    const fn = stub([200]);
    await fetchBalances();
    expect((fn.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ Authorization: "acme-1234:s3cret" });
  });
});

describe("IBAN filter", () => {
  it('treats an empty or quoted-empty value ("") as no filter', async () => {
    for (const v of ["", '""', "''"]) {
      resetQontoCache();
      saveQontoKeys({ ibans: v });
      const fn = stub([200]);
      const month = await fetchMonth(2026, 11);
      expect(month.accounts).toEqual([{ id: "a", name: "TVA" }]);
      expect(fn.mock.calls.some((c) => String(c[0]).includes("bank_account_id=a"))).toBe(true);
    }
  });
});

describe("Keys from the environment", () => {
  it("are ignored: only keys saved in the app count", async () => {
    saveQontoKeys({ clear: true });
    vi.stubEnv("QONTO_LOGIN", "env-login");
    vi.stubEnv("QONTO_SECRET_KEY", "env-secret");
    expect(qontoEnabled()).toBe(false);
    expect(qontoKeysStatus()).toMatchObject({ login: "", hasSecret: false });
    vi.unstubAllEnvs();
  });
});

describe("Month in progress", () => {
  const toParam = (fn: ReturnType<typeof stub>) => {
    const call = fn.mock.calls.find((c) => String(c[0]).includes("/v2/transactions"))!;
    return new URL(String(call[0])).searchParams.get("settled_at_to")!;
  };

  it("never asks Qonto for a date in the future, and says how far the month goes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T00:45:00Z"));
    const fn = stub([200]);
    const month = await fetchMonth(2026, 12);
    expect(new Date(toParam(fn)).getTime()).toBeLessThanOrEqual(Date.now());
    expect(month.until).toBe("2026-12-12");
  });

  it("leaves a finished month whole", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T00:45:00Z"));
    const fn = stub([200]);
    const month = await fetchMonth(2026, 11);
    expect(toParam(fn)).toBe("2026-12-02T00:00:00.000Z");
    expect(month.until).toBeUndefined();
  });

  it("does not call for a month that has not started", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T00:45:00Z"));
    const fn = stub([200]);
    const month = await fetchMonth(2027, 2);
    expect(fn.mock.calls.some((c) => String(c[0]).includes("/v2/transactions"))).toBe(false);
    expect(month.transactions).toEqual([]);
  });
});
