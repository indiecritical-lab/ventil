/**
 * Months as consecutive integers (January of year 0 is 0), so that ranges, gaps and distances
 * between months are plain arithmetic.
 */

export interface YearMonth {
  year: number;
  month: number;
}

/** Local date as YYYY-MM-DD. */
export function todayIso(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function monthIndex(year: number, month: number): number {
  return year * 12 + month - 1;
}

export function fromMonthIndex(index: number): YearMonth {
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function addMonths(year: number, month: number, delta: number): YearMonth {
  return fromMonthIndex(monthIndex(year, month) + delta);
}

/** Sort comparator, oldest month first. */
export function byMonth(a: YearMonth, b: YearMonth): number {
  return a.year - b.year || a.month - b.month;
}

/** Month index of a "YYYY-MM" or "YYYY-MM-DD" string. */
export function isoMonthIndex(iso: string): number {
  const [y, m] = iso.split("-").map(Number);
  return monthIndex(y, m);
}
