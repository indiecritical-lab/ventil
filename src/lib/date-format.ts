/** How dates are shown and typed in the app: a device preference kept in the `datefmt` cookie. */
export type DateFormat = "dmy" | "mdy" | "ymd";

export const DATE_FORMATS: DateFormat[] = ["dmy", "mdy", "ymd"];
export const DATE_FORMAT_COOKIE = "datefmt";
export const DEFAULT_DATE_FORMAT: DateFormat = "dmy";

/** Pattern shown to the user, such as "DD/MM/YYYY" ("JJ/MM/AAAA" in French). */
export function datePattern(fmt: DateFormat, lang: "fr" | "en" = "en"): string {
  const [d, m, y] = lang === "fr" ? ["JJ", "MM", "AAAA"] : ["DD", "MM", "YYYY"];
  return fmt === "dmy" ? `${d}/${m}/${y}` : fmt === "mdy" ? `${m}/${d}/${y}` : `${y}-${m}-${d}`;
}

export function parseDateFormat(v: string | undefined | null): DateFormat {
  return DATE_FORMATS.includes(v as DateFormat) ? (v as DateFormat) : DEFAULT_DATE_FORMAT;
}

/** "2026-12-31" → "31/12/2026" (dmy), "12/31/2026" (mdy) or "2026-12-31" (ymd). Anything else is returned as is. */
export function formatDate(iso: string | null | undefined, fmt: DateFormat): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const [, y, mo, d] = m;
  return fmt === "dmy" ? `${d}/${mo}/${y}` : fmt === "mdy" ? `${mo}/${d}/${y}` : `${y}-${mo}-${d}`;
}

/** Day and month only: "31/12", "12/31" or "12-31". */
export function formatDayMonth(iso: string, fmt: DateFormat): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const [, mo, d] = m;
  return fmt === "dmy" ? `${d}/${mo}` : fmt === "mdy" ? `${mo}/${d}` : `${mo}-${d}`;
}

/** "2026-12" → "12/2026", or "2026-12" in ymd. */
export function formatMonth(ym: string | null | undefined, fmt: DateFormat): string {
  if (!ym) return "";
  const m = /^(\d{4})-(\d{2})/.exec(ym);
  if (!m) return ym;
  return fmt === "ymd" ? `${m[1]}-${m[2]}` : `${m[2]}/${m[1]}`;
}

function isoOf(y: number, mo: number, d: number): string | null {
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return null;
  if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const expandYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/**
 * Typed text → ISO date, or null if it is not a real date. Accepts "/", "-", "." or spaces between parts,
 * one-digit days and months, two-digit years, and an ISO date whatever the format.
 */
export function parseDate(text: string, fmt: DateFormat): string | null {
  const s = text.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) return isoOf(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const parts = s.split(/[\s./-]+/);
  if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  if (fmt === "ymd") {
    if (parts[0].length !== 4) return null;
    return isoOf(Number(parts[0]), Number(parts[1]), Number(parts[2]));
  }
  const [a, b, y] = parts;
  if (y.length !== 2 && y.length !== 4) return null;
  const [d, mo] = fmt === "dmy" ? [a, b] : [b, a];
  return isoOf(expandYear(y), Number(mo), Number(d));
}

/** Typed month ("12/2026", "12-26", "2026-12") → "2026-12", or null. */
export function parseMonth(text: string, fmt: DateFormat): string | null {
  const s = text.trim();
  const iso = /^(\d{4})[-/.](\d{1,2})$/.exec(s);
  let y: number, mo: number;
  if (iso) [y, mo] = [Number(iso[1]), Number(iso[2])];
  else {
    if (fmt === "ymd") return null;
    const m = /^(\d{1,2})[\s./-]+(\d{2}|\d{4})$/.exec(s);
    if (!m) return null;
    [mo, y] = [Number(m[1]), expandYear(m[2])];
  }
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12) return null;
  return `${y}-${String(mo).padStart(2, "0")}`;
}
