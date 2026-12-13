/**
 * Expense categories. The bank import takes each expense's top-level Qonto category, or guesses one
 * from keywords when Qonto has none. A category is any short text; built-in keys are shown translated.
 * Categories are tracking only and never change the pocket math.
 */
import { norm, type BankTx } from "./bank/transactions";
import { toCents } from "./money";

export const EXPENSE_CATEGORIES = [
  "software",
  "hardware",
  "telecom",
  "travel",
  "meals",
  "fees",
  "bank",
  "marketing",
  "office",
  "subcontracting",
  "training",
  "rent",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** HT amount per category for one month (euros). Keys: a Qonto category name or an ExpenseCategory key. */
export type CategoryAmounts = Record<string, number>;

/** Longest category name kept, and most categories per month. */
export const CATEGORY_MAX_LENGTH = 80;
const MAX_CATEGORIES = 60;

/** Display name: the translated label of a built-in key, else the name itself. */
export function categoryLabel(labels: Record<string, string>, key: string): string {
  return labels[key] ?? key;
}

/** Qonto's legacy enum categories (e.g. "online_service") and "no category" values are not used as names. */
const LEGACY_ENUM = /^[a-z]+(_[a-z]+)*$/;
const NOT_A_NAME = /^(|autres?|other|non categoris\w*|sans categorie|uncategori[sz]ed|a categoriser|to categori[sz]e)$/;

/** The top-level Qonto cashflow category of a transaction ("Logiciels / Abonnements" → "Logiciels"), or null. */
export function qontoCategory(tx: Pick<BankTx, "category">): string | null {
  const top = (tx.category ?? "").split(" / ")[0].trim();
  if (!top || LEGACY_ENUM.test(top) || NOT_A_NAME.test(norm(top).trim())) return null;
  return top.slice(0, CATEGORY_MAX_LENGTH);
}

/** Category suggested for an expense row: Qonto's own, else a keyword guess. */
export function suggestCategory(tx: Pick<BankTx, "category" | "counterparty" | "note" | "reference">): string {
  return qontoCategory(tx) ?? guessCategory(tx);
}

/** Looks like equipment to depreciate, from the category, counterparty or note. */
export function looksLikeEquipment(tx: Pick<BankTx, "category" | "counterparty" | "note" | "reference">, category?: string): boolean {
  const text = norm(`${category ?? ""} ${tx.category ?? ""} ${tx.counterparty} ${tx.note ?? ""} ${tx.reference ?? ""}`).replace(/_/g, " ");
  return /materiel|hardware|equipement|equipment|informatique|ordinateur|computer|laptop|macbook|imac|ecran|monitor|mobilier|furniture|outillage|machine|electronic|apple store|\bldlc\b|immobilisation/.test(
    text,
  );
}

/** Keyword rules, tried in order on the normalized category + counterparty + note. */
const RULES: [ExpenseCategory, RegExp][] = [
  ["meals", /restaura|\brepas\b|\bmeals?\b|\bfood\b|\bbars?\b|\bcafes?\b|deliveroo|uber ?eats|just ?eat|brasserie|boulangerie/],
  [
    "travel",
    /transport|\btravel|voyage|deplacement|\btrains?\b|sncf|\bouigo\b|\buber\b|\btaxi|\bbolt\b|\bavion|air ?france|easyjet|ryanair|hotel|airbnb|booking\.com|carburant|\bfuel\b|essence|station service|parking|peage|gas station|autoroute|\bnavigo\b|\bratp\b|blablacar|location de voiture|car rental/,
  ],
  ["telecom", /telecom|telephon|\binternet\b|\bmobile\b|free ?mobile|\bfree\b|\borange\b|\bsfr\b|bouygues|\bsosh\b|red by sfr/],
  [
    "software",
    /logiciel|online service|\bsaas\b|abonnement|software|subscription|\bapps?\b|github|google (workspace|cloud|gsuite)|notion|adobe|figma|slack|microsoft|openai|anthropic|\baws\b|amazon web services|vercel|netlify|\bovh|hetzner|scaleway|heroku|digitalocean|hosting|hebergement|nom de domaine|domain|jetbrains|atlassian|zoom|dropbox|icloud|1password|cloudflare|stripe/,
  ],
  [
    "hardware",
    /materiel|equipment|hardware|ordinateur|computer|apple store|\bldlc\b|boulanger|\bfnac\b|darty|materiel informatique|ecran|monitor|electronic/,
  ],
  [
    "fees",
    /honoraires|comptab|accounting|expert.comptable|juridique|\blegal\b|avocat|lawyer|notaire|greffe|infogreffe|legalstart|legalplace|conseil|consulting fees/,
  ],
  ["bank", /banque|\bbank|frais bancaires|bank fees|qonto|assurance|insurance|hiscox|\baxa\b|\bmaif\b|mutuelle|prevoyance/],
  ["marketing", /marketing|publicite|advertising|\bads\b|linkedin|facebook|\bmeta\b|google ads|communication|sponsor|evenement|event/],
  ["subcontracting", /sous.traitan|subcontract|freelance|prestataire|\bmalt\b|contractor/],
  ["training", /formation|training|udemy|coursera|\blivres?\b|\bbooks?\b|conference|seminaire/],
  ["rent", /\bloyer|\brent\b|coworking|wework|domiciliation|bureaux? partage/],
  ["office", /fournitures|office supplies|\boffice\b|bureau|papeterie|amazon|la poste|\bposte\b|colis|shipping|imprim/],
];

/** Category guessed for an expense transaction; "other" when nothing matches. */
export function guessCategory(tx: Pick<BankTx, "category" | "counterparty" | "note" | "reference">): ExpenseCategory {
  const text = norm(`${tx.category ?? ""} ${tx.counterparty} ${tx.note ?? ""} ${tx.reference ?? ""}`).replace(/_/g, " ");
  return RULES.find(([, rx]) => rx.test(text))?.[0] ?? "other";
}

/**
 * Keeps categories with a name and a non-zero amount, names trimmed (same name after trimming is
 * merged), amounts rounded to the cent, sorted by name. Null when nothing is left.
 */
export function cleanCategories(c: Record<string, unknown> | null | undefined): CategoryAmounts | null {
  if (!c) return null;
  const cents = new Map<string, number>();
  for (const [raw, v] of Object.entries(c)) {
    const k = raw.trim().slice(0, CATEGORY_MAX_LENGTH);
    if (!k || typeof v !== "number" || !Number.isFinite(v)) continue;
    cents.set(k, (cents.get(k) ?? 0) + toCents(v));
  }
  const out: CategoryAmounts = {};
  for (const k of [...cents.keys()].sort().slice(0, MAX_CATEGORIES)) if (cents.get(k)) out[k] = cents.get(k)! / 100;
  return Object.keys(out).length ? out : null;
}

export interface CategoryLine {
  /** A category name or built-in key, or "uncategorized" for expenses no breakdown covers. */
  key: string;
  total: number;
  /** Share of the year's expenses HT (0 to 1). */
  share: number;
  /** HT amount per month, index 0 = January. */
  months: number[];
}

/** Month shape the breakdown needs (db Entry satisfies it). */
export interface CategoryRow {
  year: number;
  month: number;
  expenses: { ht: number };
  input: { categories?: Partial<Record<string, number>> };
}

/**
 * Yearly expenses HT by category, largest first. Whatever a month's breakdown does not cover
 * (months typed by hand, expenses edited after the import) is "uncategorized".
 */
export function categoryBreakdown(rows: CategoryRow[], year: number): { total: number; lines: CategoryLine[] } {
  const cents = new Map<CategoryLine["key"], number[]>();
  const add = (k: CategoryLine["key"], m: number, c: number) => {
    if (!cents.has(k)) cents.set(k, Array(12).fill(0));
    cents.get(k)![m - 1] += c;
  };
  let total = 0;
  for (const r of rows.filter((x) => x.year === year)) {
    const exp = toCents(r.expenses.ht);
    total += exp;
    let covered = 0;
    for (const [k, v] of Object.entries(r.input.categories ?? {})) {
      const c = toCents(v ?? 0);
      covered += c;
      add(k, r.month, c);
    }
    if (exp - covered !== 0) add("uncategorized", r.month, exp - covered);
  }
  const lines = [...cents.entries()]
    .map(([key, m]) => {
      const sum = m.reduce((a, b) => a + b, 0);
      return { key, total: sum / 100, share: total > 0 ? sum / total : 0, months: m.map((c) => c / 100) };
    })
    .filter((l) => toCents(l.total) !== 0)
    .sort((a, b) => b.total - a.total);
  return { total: total / 100, lines };
}

/**
 * A year with no saved month, estimated like the projection: each category's average month over the
 * last three saved months before the year, repeated twelve times. Null without an earlier saved month.
 */
export function categoryEstimate(
  rows: CategoryRow[],
  year: number,
): { total: number; lines: CategoryLine[]; basis: { year: number; month: number }[] } | null {
  const recent = rows
    .filter((r) => r.year < year)
    .sort((a, b) => b.year - a.year || b.month - a.month)
    .slice(0, 3);
  if (!recent.length) return null;
  const n = recent.length;
  // The recent months as one pseudo-year (distinct month slots), then each category's average x 12.
  const pseudo = recent.map((r, i) => ({ ...r, year, month: i + 1 }));
  const { total, lines } = categoryBreakdown(pseudo, year);
  const perMonth = (x: number) => Math.round(toCents(x) / n);
  const totalCents = perMonth(total) * 12;
  return {
    total: totalCents / 100,
    lines: lines.map((l) => ({ ...l, total: (perMonth(l.total) * 12) / 100, months: Array(12).fill(perMonth(l.total) / 100) })),
    basis: recent.map((r) => ({ year: r.year, month: r.month })),
  };
}

/** Same categories and amounts (to the cent), whatever the key order. */
export function sameCategories(
  a: Record<string, number | undefined> | undefined,
  b: Record<string, number | undefined> | undefined,
): boolean {
  const ca = cleanCategories(a) ?? {};
  const cb = cleanCategories(b) ?? {};
  return JSON.stringify(ca) === JSON.stringify(cb);
}

/** The same breakdown with built-in keys turned into their labels (how the month form shows them). */
export function labelKeys(c: Partial<Record<string, number>> | undefined, labels: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(c ?? {})) if (v) out[categoryLabel(labels, k)] = (out[categoryLabel(labels, k)] ?? 0) + v;
  return out;
}
