/**
 * Plan comptable général (PCG) accounts for imported bank lines. Each line gets a suggested account
 * (706 for a sale, 6xx by expense category, 455 for the current account, 44551 for a TVA payment...),
 * which the user can change in the import review. The same accounts feed the line tables of the
 * accountant exports and the FEC file. Suggestions are guesses for a small service company; the
 * accountant has the last word.
 */
import { cashDest, isTvaPayment, norm, vatCents, type BankTx, type RowChoice, type TxKind } from "./bank/transactions";
import { guessCategory, type ExpenseCategory } from "./categories";
import { rulesOf, type LegalForm } from "./legal-forms";
import { DICTS } from "./i18n";
import { toCents } from "./money";

/** Accounts Ventil suggests or lists, with their PCG name (French: it goes into the FEC file). */
const PCG: Record<string, string> = {
  "1013": "Capital souscrit - appelé, versé",
  "164": "Emprunts auprès des établissements de crédit",
  "2183": "Matériel de bureau et matériel informatique",
  "2184": "Mobilier",
  "261": "Titres de participation",
  "271": "Titres immobilisés (droit de propriété)",
  "421": "Personnel - Rémunérations dues",
  "431": "Sécurité sociale",
  "444": "État - Impôts sur les bénéfices",
  "44551": "TVA à décaisser",
  "44562": "TVA déductible sur immobilisations",
  "44566": "TVA déductible sur autres biens et services",
  "44571": "TVA collectée",
  "455": "Associés - Comptes courants",
  "471": "Compte d'attente",
  "508": "Autres valeurs mobilières et créances assimilées",
  "512": "Banques",
  "580": "Virements internes",
  "604": "Achats d'études et prestations de services",
  "6061": "Fournitures non stockables (eau, énergie...)",
  "6063": "Fournitures d'entretien et de petit équipement",
  "6064": "Fournitures administratives",
  "611": "Sous-traitance générale",
  "6132": "Locations immobilières",
  "6135": "Locations mobilières",
  "6156": "Maintenance",
  "616": "Primes d'assurances",
  "6185": "Frais de colloques, séminaires, conférences",
  "6226": "Honoraires",
  "623": "Publicité, publications, relations publiques",
  "6251": "Voyages et déplacements",
  "6256": "Missions",
  "6257": "Réceptions",
  "626": "Frais postaux et frais de télécommunications",
  "627": "Services bancaires et assimilés",
  "628": "Divers",
  "635": "Autres impôts, taxes et versements assimilés",
  "63511": "Contribution économique territoriale",
  "641": "Rémunérations du personnel",
  "644": "Rémunération du travail de l'exploitant",
  "645": "Charges de sécurité sociale et de prévoyance",
  "646": "Cotisations sociales personnelles de l'exploitant",
  "651": "Redevances pour concessions, brevets, licences, logiciels",
  "661": "Charges d'intérêts",
  "706": "Prestations de services",
  "707": "Ventes de marchandises",
  "708": "Produits des activités annexes",
  "74": "Subventions d'exploitation",
  "768": "Autres produits financiers",
};

/** Bank account and TVA accounts used by the entries. */
export const BANK = "512";
const TVA_COLLECTED = "44571";
const TVA_DEDUCTIBLE = "44566";
const TVA_ON_ASSETS = "44562";

/** A valid account number: 2 to 10 digits, class 1 to 8. */
export function isAccount(s: string | null | undefined): s is string {
  return !!s && /^[1-8]\d{1,9}$/.test(s);
}

/** Name of an account: its own, else that of the longest known prefix ("61350" → Locations mobilières), else "Compte n". */
export function accountLabel(n: string): string {
  for (let i = n.length; i >= 2; i--) {
    const l = PCG[n.slice(0, i)];
    if (l) return l;
  }
  return `Compte ${n}`;
}

const CATEGORY_ACCOUNT: Record<ExpenseCategory, string> = {
  software: "6135",
  hardware: "6063",
  telecom: "626",
  travel: "6251",
  meals: "6257",
  fees: "6226",
  bank: "627",
  marketing: "623",
  office: "6064",
  subcontracting: "611",
  training: "6185",
  rent: "6132",
  other: "628",
};

/** Built-in category labels in both languages, back to their key. */
const LABEL_TO_KEY: Record<string, ExpenseCategory> = (() => {
  const out: Record<string, ExpenseCategory> = {};
  for (const d of Object.values(DICTS)) {
    for (const [k, v] of Object.entries(d.cat)) if (k in CATEGORY_ACCOUNT) out[norm(v).trim()] = k as ExpenseCategory;
  }
  for (const k of Object.keys(CATEGORY_ACCOUNT)) out[k] = k as ExpenseCategory;
  return out;
})();

/** Expense account for a line: from its category (built-in or Qonto's), then keywords. */
function expenseAccount(tx: BankTx, choice: RowChoice): string {
  const text = norm(`${choice.category ?? ""} ${tx.category ?? ""} ${tx.counterparty} ${tx.note ?? ""}`);
  if (/assurance|insurance|hiscox|\baxa\b|\bmaif\b|prevoyance|mutuelle/.test(text)) return "616";
  const key =
    LABEL_TO_KEY[norm(choice.category).trim()] ?? guessCategory({ ...tx, category: `${choice.category ?? ""} ${tx.category ?? ""}` });
  return CATEGORY_ACCOUNT[key];
}

/** Ventil's account for the non-bank side of a line, before any choice of the user. */
export function suggestAccount(tx: BankTx, choice: RowChoice, kind: TxKind | undefined, legalForm: LegalForm): string {
  const tns = rulesOf(legalForm).regime === "tns";
  if (choice.assignment === "revenue") return "706";
  if (choice.assignment === "expense") {
    if (tx.side === "debit" && choice.assetYears)
      return /mobilier|furniture|bureau assis|chaise|siege/.test(norm(`${tx.counterparty} ${tx.note ?? ""} ${choice.category ?? ""}`))
        ? "2184"
        : "2183";
    return expenseAccount(tx, choice);
  }
  const text = norm(`${tx.category ?? ""} ${tx.counterparty} ${tx.reference ?? ""} ${tx.note ?? ""}`);
  const dest = cashDest(tx, choice, kind);
  if (dest === "cca") return "455";
  if (dest === "loan") return "164";
  if (dest === "capital") return "1013";
  if (dest === "dividend") return "761";
  if (dest === "other") {
    if (/capital/.test(text)) return tx.side === "credit" ? "1013" : "261";
    if (/\bprets?\b|emprunt|\bloans?\b/.test(text)) return "164";
    if (/subvention|\baides?\b|\bgrants?\b/.test(text) && tx.side === "credit") return "74";
    if (/placement|epargne|compte a terme|savings/.test(text)) return "508";
    return "471";
  }
  switch (kind) {
    case "internal":
      return "580";
    case "urssaf":
      return tns ? "646" : "645";
    case "tax":
      if (isTvaPayment(tx)) return "44551";
      if (/\bcfe\b|cotisation fonciere|\bcet\b/.test(text)) return "63511";
      return "444";
    case "salary":
      return tns ? "644" : "641";
    default:
      return "471";
  }
}

/** The account a line goes to: the user's when valid, else Ventil's suggestion. */
export function accountFor(tx: BankTx, choice: RowChoice, kind: TxKind | undefined, legalForm: LegalForm): string {
  return isAccount(choice.account) ? choice.account : suggestAccount(tx, choice, kind, legalForm);
}

/** One side of an entry, in cents (exactly one of debit/credit is non-zero). */
export interface EntryLine {
  account: string;
  debit: number;
  credit: number;
}

/**
 * The double entry of one bank line: the bank on one side, the line's account (HT) and its TVA on the
 * other. Money in debits the bank; refunds reverse the sides of their revenue or expense account.
 * Balanced to the cent by construction.
 */
export function lineEntry(tx: BankTx, choice: RowChoice, kind: TxKind | undefined, legalForm: LegalForm, bank = BANK): EntryLine[] {
  const ttc = toCents(tx.amount);
  if (ttc === 0) return [];
  const inflow = tx.side === "credit";
  const side = (account: string, amount: number, debit: boolean): EntryLine => ({
    account,
    debit: debit ? amount : 0,
    credit: debit ? 0 : amount,
  });
  const out: EntryLine[] = [side(bank, ttc, inflow)];
  const account = accountFor(tx, choice, kind, legalForm);
  if (choice.assignment === "exclude") {
    out.push(side(account, ttc, !inflow));
    return out;
  }
  const vat = Math.max(0, Math.min(ttc, vatCents(tx, choice.vatRate)));
  out.push(side(account, ttc - vat, !inflow));
  if (vat > 0) {
    const vatAccount = choice.assignment === "revenue" ? TVA_COLLECTED : account.startsWith("2") ? TVA_ON_ASSETS : TVA_DEDUCTIBLE;
    out.push(side(vatAccount, vat, !inflow));
  }
  return out.filter((l) => l.debit || l.credit);
}

/** Accounts offered in the review's account box: the chart above, by number. */
export const ACCOUNT_OPTIONS: { value: string; label: string }[] = Object.entries(PCG)
  .filter(([n]) => n !== BANK)
  .map(([value, label]) => ({ value, label }))
  .sort((a, b) => a.value.localeCompare(b.value));
