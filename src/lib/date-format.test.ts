import { describe, expect, it } from "vitest";
import { formatDate, formatDayMonth, formatMonth, parseDate, parseDateFormat, parseMonth } from "./date-format";

describe("date format", () => {
  it("formats ISO dates", () => {
    expect(formatDate("2026-12-05", "dmy")).toBe("05/12/2026");
    expect(formatDate("2026-12-05", "mdy")).toBe("12/05/2026");
    expect(formatDate("2026-12-05", "ymd")).toBe("2026-12-05");
    expect(formatDate("", "dmy")).toBe("");
    expect(formatDayMonth("2026-12-05", "dmy")).toBe("05/12");
    expect(formatMonth("2026-03", "dmy")).toBe("03/2026");
    expect(formatMonth("2026-03", "ymd")).toBe("2026-03");
  });

  it("parses typed dates in the chosen order", () => {
    expect(parseDate("05/12/2026", "dmy")).toBe("2026-12-05");
    expect(parseDate("5.12.26", "dmy")).toBe("2026-12-05");
    expect(parseDate("12/05/2026", "mdy")).toBe("2026-12-05");
    expect(parseDate("2026-12-05", "dmy")).toBe("2026-12-05");
    expect(parseDate("2026/12/5", "ymd")).toBe("2026-12-05");
  });

  it("rejects impossible or partial dates", () => {
    expect(parseDate("31/02/2026", "dmy")).toBeNull();
    expect(parseDate("13/13/2026", "dmy")).toBeNull();
    expect(parseDate("05/12", "dmy")).toBeNull();
    expect(parseDate("05/12/202", "dmy")).toBeNull();
    expect(parseDate("abc", "dmy")).toBeNull();
    expect(parseDate("29/02/2028", "dmy")).toBe("2028-02-29");
  });

  it("parses months", () => {
    expect(parseMonth("3/2026", "dmy")).toBe("2026-03");
    expect(parseMonth("2026-03", "dmy")).toBe("2026-03");
    expect(parseMonth("03/26", "mdy")).toBe("2026-03");
    expect(parseMonth("13/2026", "dmy")).toBeNull();
  });

  it("defaults unknown cookie values to DD/MM/YYYY", () => {
    expect(parseDateFormat(undefined)).toBe("dmy");
    expect(parseDateFormat("ymd")).toBe("ymd");
    expect(parseDateFormat("x")).toBe("dmy");
  });
});
