import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXAMPLE_ENV, exampleSecretsInUse } from "./example-env";

const file = readFileSync(join(process.cwd(), ".env.example"), "utf8");
const values = Object.fromEntries(
  file
    .split("\n")
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);

describe(".env.example", () => {
  it("holds the example secrets the health check knows", () => {
    for (const [k, v] of Object.entries(EXAMPLE_ENV)) expect(values[k]).toBe(v);
    expect(exampleSecretsInUse(values)).toEqual(Object.keys(EXAMPLE_ENV));
  });
  it("has no Qonto variable (keys are entered in the app)", () => {
    expect(Object.keys(values).filter((k) => k.startsWith("QONTO"))).toEqual([]);
  });
  it("lets real values through", () => {
    expect(exampleSecretsInUse({ APP_PASSWORD: "something else", SESSION_SECRET: "" })).toEqual([]);
  });
});
