import { describe, expect, it } from "vitest";
import { parseMonthInput } from "./validate";
import { DEFAULT_INPUT } from "./pockets";

describe("parseMonthInput: paidFromMain", () => {
  const body = (paidFromMain: unknown) => ({ year: 2026, month: 12, ...DEFAULT_INPUT, paidFromMain });

  it("keeps the parts above zero, rounded", () => {
    const r = parseMonthInput(body({ tva: 400.004, urssaf: 0 }));
    expect(typeof r === "string" ? r : r.input.paidFromMain).toEqual({ tva: 400 });
  });

  it("drops it when empty or missing", () => {
    for (const v of [undefined, null, {}, { isCfe: 0 }]) {
      const r = parseMonthInput(body(v));
      expect(typeof r === "string" ? r : r.input.paidFromMain).toBeUndefined();
    }
  });

  it("refuses other keys and bad amounts", () => {
    expect(typeof parseMonthInput(body({ cfe: 10 }))).toBe("string");
    expect(typeof parseMonthInput(body({ tva: -1 }))).toBe("string");
    expect(typeof parseMonthInput(body([1]))).toBe("string");
  });
});
