import { describe, expect, it } from "vitest";
import { addMonths, byMonth, fromMonthIndex, isoMonthIndex, monthIndex } from "./months";

describe("month index", () => {
  it("round-trips every month", () => {
    for (let m = 1; m <= 12; m++) expect(fromMonthIndex(monthIndex(2026, m))).toEqual({ year: 2026, month: m });
  });

  it("counts months across years", () => {
    expect(monthIndex(2027, 1) - monthIndex(2026, 12)).toBe(1);
    expect(addMonths(2026, 11, 3)).toEqual({ year: 2027, month: 2 });
    expect(addMonths(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
  });

  it("reads YYYY-MM and YYYY-MM-DD", () => {
    expect(isoMonthIndex("2026-03")).toBe(monthIndex(2026, 3));
    expect(isoMonthIndex("2026-03-31")).toBe(monthIndex(2026, 3));
  });

  it("sorts oldest first", () => {
    const rows = [
      { year: 2026, month: 2 },
      { year: 2025, month: 12 },
      { year: 2026, month: 1 },
    ];
    expect(rows.sort(byMonth)).toEqual([
      { year: 2025, month: 12 },
      { year: 2026, month: 1 },
      { year: 2026, month: 2 },
    ]);
  });
});
