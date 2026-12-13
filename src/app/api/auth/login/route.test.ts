import { describe, expect, it } from "vitest";
import { POST } from "./route";

const attempt = (forwardedFor: string) =>
  POST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": forwardedFor },
      body: JSON.stringify({ password: "wrong" }),
    }),
  );

describe("login brute-force brake", () => {
  it("is not bypassed by made-up X-Forwarded-For addresses", { timeout: 30_000 }, async () => {
    process.env.APP_PASSWORD = "the right passphrase";
    const statuses: number[] = [];
    for (let i = 0; i < 35; i++) statuses.push((await attempt(`10.0.0.${i}, 203.0.113.7`)).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10).every((s) => s === 429)).toBe(true);
  });
});
