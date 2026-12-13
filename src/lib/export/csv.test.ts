import { describe, expect, it } from "vitest";
import { entriesToCsv, type CsvEntry } from "./csv";
import { computeMonth, DEFAULT_INPUT, DEFAULT_SETTINGS } from "../pockets";

function entry(month: number, debit: number, note: string | null = null): CsvEntry {
  const r = computeMonth({ year: 2026, month, ...DEFAULT_INPUT, urssafDebitPaid: debit }, DEFAULT_SETTINGS);
  return { ...r, year: 2026, month, note };
}

describe("entriesToCsv", () => {
  it("writes a BOM, a header and one French-formatted row per month with running URSSAF totals", () => {
    const csv = entriesToCsv([entry(2, 500), entry(1, 0)]);
    expect(csv.startsWith("﻿Year;Month;")).toBe(true);
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(3);
    const jan = lines[1].split(";");
    const feb = lines[2].split(";");
    expect(jan.slice(0, 2)).toEqual(["2026", "01"]);
    expect(jan[9]).toBe("1600,00"); // TVA pocket
    expect(jan[10]).toBe("1575,00"); // URSSAF pocket
    expect(feb[18]).toBe("3150,00"); // cumulative URSSAF saved
    expect(feb[19]).toBe("500,00"); // cumulative debits paid
    expect(feb[20]).toBe("2650,00"); // buffer
  });

  it("quotes notes with separators and neutralises formulas", () => {
    const csv = entriesToCsv([entry(1, 0, 'a;b "c"'), entry(2, 0, "=HYPERLINK(1)")]);
    const lines = csv.trim().split("\r\n");
    expect(lines[1].endsWith(';"a;b ""c"""')).toBe(true);
    expect(lines[2].endsWith(";'=HYPERLINK(1)")).toBe(true);
  });

  it("uses French headers when asked", () => {
    expect(entriesToCsv([entry(1, 0)], "fr").startsWith("\uFEFFAnnée;Mois;CA HT;")).toBe(true);
  });
});
