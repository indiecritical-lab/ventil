const eurFmt = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const pctFmt = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 2 });

export function eur(value: number): string {
  return eurFmt.format(value);
}

export function pct(rate: number): string {
  return pctFmt.format(rate);
}

/** Amount as a French bank form expects it ("1600,00"); nothing to transfer copies as "0,00". */
export function transferAmount(value: number): string {
  return Math.max(0, value).toFixed(2).replace(".", ",");
}

const MONTHS_FR = [
  "Janvier",
  "Fevrier",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Aout",
  "Septembre",
  "Octobre",
  "Novembre",
  "Decembre",
] as const;

/** Transfer reference such as "Provision TVA - Decembre 2026". ASCII only: some banks reject accents. */
export function transferNote(pocket: string, year: number, month: number): string {
  return `Provision ${pocket} - ${MONTHS_FR[month - 1]} ${year}`;
}
