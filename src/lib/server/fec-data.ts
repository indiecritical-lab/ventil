import { buildLedger, fecPeriod, monthLedger, type Ledger, type SavedMonth } from "../export/fec";
import { getCompany } from "./company";
import { getSettings, listLines } from "./db";

/**
 * The bank journal for a FEC export of the current company: a year (`month` null), or one month
 * numbered as in its whole exercise, so the monthly files fit together like the yearly one.
 */
export function fecData(
  year: number,
  month: number | null,
): {
  ledger: Ledger;
  months: SavedMonth[];
  from: string;
  to: string;
  /** Year whose 31 December closes the exercise (names the file). */
  closingYear: number;
  siren: string;
  accountLength: number;
} {
  const settings = getSettings();
  const siren = getCompany().siren.replace(/\D/g, "");
  const accountLength = settings.fecAccountLength ?? 0;
  if (month === null) {
    const period = fecPeriod(year, settings.firstExerciseEnd, settings.businessStart);
    const months = listLines(period.from, period.to);
    return { ledger: buildLedger(months, settings.legalForm), months, ...period, closingYear: year, siren, accountLength };
  }
  // The exercise this month belongs to: its calendar year, or a first exercise running to firstExerciseEnd.
  const start = settings.businessStart.slice(0, 7);
  const inLongFirst = settings.firstExerciseEnd > year && /^\d{4}-\d{2}$/.test(start) && start.slice(0, 4) <= String(year);
  const closingYear = inLongFirst ? settings.firstExerciseEnd : year;
  const exercise = fecPeriod(closingYear, settings.firstExerciseEnd, settings.businessStart);
  const ym = `${year}-${String(month).padStart(2, "0")}`;
  const all = listLines(exercise.from, ym);
  const ledger = monthLedger(buildLedger(all, settings.legalForm), all, ym);
  return { ledger, months: all.filter((m) => m.year === year && m.month === month), from: ym, to: ym, closingYear, siren, accountLength };
}
