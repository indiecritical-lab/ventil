/**
 * The legal structures Ventil supports and the social rules each one implies: TNS manager (SARL,
 * EURL, paid SCI gérant) or assimilé salarié président (SAS, SASU). The rules and their sources are
 * in docs/COMPANIES.md.
 */
export const LEGAL_FORMS = ["SARL", "EURL", "SAS", "SASU", "SCI"] as const;
export type LegalForm = (typeof LEGAL_FORMS)[number];

/** How the manager's pay is covered: TNS (SSI), assimilé salarié (régime général). */
export type SocialRegime = "tns" | "assimile";

export interface FormRules {
  regime: SocialRegime;
  /** Minimum contributions owed without pay (cotisations minimales TNS). */
  minimumContributions: boolean;
  /** Provisional URSSAF debits regularised the following year (TNS). */
  regularisation: boolean;
  /** Dividends above 10% of capital + premiums + CCA bear TNS contributions (SARL/EURL gérant). */
  dividendTnsRule: boolean;
  /** The manager is usually not paid (SCI): new months start at 0 pay. */
  unpaidByDefault: boolean;
}

const FORM_RULES: Record<LegalForm, FormRules> = {
  SARL: { regime: "tns", minimumContributions: true, regularisation: true, dividendTnsRule: true, unpaidByDefault: false },
  EURL: { regime: "tns", minimumContributions: true, regularisation: true, dividendTnsRule: true, unpaidByDefault: false },
  SAS: { regime: "assimile", minimumContributions: false, regularisation: false, dividendTnsRule: false, unpaidByDefault: false },
  SASU: { regime: "assimile", minimumContributions: false, regularisation: false, dividendTnsRule: false, unpaidByDefault: false },
  SCI: { regime: "tns", minimumContributions: false, regularisation: true, dividendTnsRule: false, unpaidByDefault: true },
};

export function isLegalForm(v: unknown): v is LegalForm {
  return typeof v === "string" && (LEGAL_FORMS as readonly string[]).includes(v);
}

export function rulesOf(form: LegalForm | undefined): FormRules {
  return FORM_RULES[form ?? "SARL"] ?? FORM_RULES.SARL;
}

/** Contributions of a président de SAS/SASU as a share of net pay: typical (default) and low-pay presets. */
export const ASSIMILE_RATES = { low: 0.75, typical: 0.8, high: 0.82 } as const;

/**
 * Default taxation of the profit: an EURL owned by one person and an SCI are at IR unless they opt for
 * IS; SARL and SAS/SASU are at IS (SARL de famille and young SAS can opt for IR).
 */
export function defaultTaxRegime(form: LegalForm): "IS" | "IR" {
  return form === "EURL" || form === "SCI" ? "IR" : "IS";
}

/**
 * Settings a new company of this form starts with (on top of Ventil's defaults). The URSSAF schedule
 * values `dsn15` / `dsnQuarterly` are the DSN payment dates of an assimilé salarié.
 */
export function formDefaults(form: LegalForm, taxRegime: "IS" | "IR" = defaultTaxRegime(form)) {
  return { ...structureDefaults(form), taxRegime };
}

function structureDefaults(form: LegalForm) {
  switch (form) {
    case "SAS":
    case "SASU":
      return { legalForm: form, urssafRate: ASSIMILE_RATES.typical, urssafMinAnnual: 0, urssafSchedule: "dsn15" as const };
    case "SCI":
      // Bare residential letting: no TVA and no CFE. Commercial or furnished letting can differ: settings.
      return { legalForm: form, urssafMinAnnual: 0, tvaRate: 0, cfeMonthly: 0, urssafSchedule: "monthly5" as const };
    default:
      return { legalForm: form };
  }
}

/**
 * Social settings a company takes when its structure changes in the settings (rates, minimum,
 * schedule); TVA and CFE are left alone because they depend on the activity, not the structure.
 */
export function socialDefaults(form: LegalForm): {
  legalForm: LegalForm;
  urssafRate: number;
  urssafMinAnnual: number;
  urssafSchedule: "monthly5" | "dsn15";
} {
  const r = rulesOf(form);
  if (r.regime === "assimile") return { legalForm: form, urssafRate: ASSIMILE_RATES.typical, urssafMinAnnual: 0, urssafSchedule: "dsn15" };
  return { legalForm: form, urssafRate: 0.45, urssafMinAnnual: r.minimumContributions ? 1_255 : 0, urssafSchedule: "monthly5" };
}

/** The URSSAF schedule to use: a schedule that does not fit the structure falls back to its default. */
export function effectiveSchedule<S extends string>(form: LegalForm | undefined, schedule: S): S | "dsn15" | "monthly5" {
  const dsn = schedule === "dsn15" || schedule === "dsnQuarterly";
  if (rulesOf(form).regime === "assimile") return dsn ? schedule : "dsn15";
  return dsn ? "monthly5" : schedule;
}
