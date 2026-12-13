import { describe, expect, it } from "vitest";
import { invoiceEstimate } from "./invoice-estimate";

const inv = (amountTtc: number, dueOn: string, paidOn: string | null = null) => ({ amountTtc, dueOn, paidOn });

describe("invoiceEstimate", () => {
  const today = "2026-12-11";

  it("adds the invoices due in the month, TTC", () => {
    const list = [inv(1200, "2026-12-20"), inv(3600.5, "2026-12-31"), inv(999, "2027-01-05")];
    expect(invoiceEstimate(list, 2026, 12, today)).toEqual({ amount: 4800.5, count: 2, overdue: 0 });
    expect(invoiceEstimate(list, 2027, 1, today)).toEqual({ amount: 999, count: 1, overdue: 0 });
  });

  it("counts a paid invoice in the month it was paid", () => {
    const list = [inv(500, "2026-11-30", "2026-12-02")];
    expect(invoiceEstimate(list, 2026, 12, today)?.amount).toBe(500);
    expect(invoiceEstimate(list, 2026, 11, today)).toBeNull();
  });

  it("moves unpaid overdue invoices to the current month", () => {
    const list = [inv(800, "2026-10-15"), inv(200, "2026-12-05")];
    expect(invoiceEstimate(list, 2026, 12, today)).toEqual({ amount: 1000, count: 2, overdue: 2 });
    expect(invoiceEstimate(list, 2026, 10, today)).toBeNull();
  });

  it("returns null when nothing falls in the month", () => {
    expect(invoiceEstimate([], 2026, 12, today)).toBeNull();
  });
});
