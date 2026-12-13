import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { proxy } from "./proxy";

afterEach(() => {
  delete process.env.APP_PASSWORD;
});

describe("proxy", () => {
  it("sends a CSP with a fresh nonce and hands the nonce to the page", async () => {
    process.env.APP_PASSWORD = "a long enough password";
    const a = await proxy(new NextRequest("http://localhost/login"));
    const b = await proxy(new NextRequest("http://localhost/login"));
    const csp = a.headers.get("content-security-policy") ?? "";
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(b.headers.get("content-security-policy")).not.toContain(nonce!);
    expect(a.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
  });

  it("refuses a cross-site write and an anonymous API call", async () => {
    process.env.APP_PASSWORD = "a long enough password";
    const cross = await proxy(
      new NextRequest("http://localhost/api/settings", { method: "PUT", headers: { "sec-fetch-site": "cross-site" } }),
    );
    expect(cross.status).toBe(403);
    const anon = await proxy(new NextRequest("http://localhost/api/settings"));
    expect(anon.status).toBe(401);
  });
});
