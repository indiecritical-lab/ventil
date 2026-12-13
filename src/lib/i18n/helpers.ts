/** Small formatters for the parameterised strings of the dictionaries. */

export type V = Record<string, string | number | null | undefined>;

export const n = (v: unknown) => Number(v ?? 0);

export const dt = (iso: unknown, locale: string) =>
  iso
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(String(iso)))
    : "—";

export const kb = (b: unknown) =>
  n(b) >= 1_048_576 ? `${(n(b) / 1_048_576).toFixed(1)} Mo` : `${Math.max(1, Math.round(n(b) / 1024))} Ko`;
