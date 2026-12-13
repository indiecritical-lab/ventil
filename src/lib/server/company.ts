import { deleteCompanyData, getDb, withDefaults } from "./db";
import { FIRST_COMPANY, cid } from "./scope";
import { formDefaults, isLegalForm, type LegalForm } from "../legal-forms";
import { DEFAULT_SETTINGS, type Settings } from "../pockets";

/**
 * Companies and their PDF header (name, SIREN, address, colours, logo). The logo is a small BLOB so
 * the database backups include it. Functions without an id work on the current company.
 */

export interface Company {
  name: string;
  siren: string;
  address: string;
  /** Main PDF colour (bands, headings, table heads), #rrggbb. */
  brandColor: string;
  /** Light PDF colour (thin rules, tints of fills), #rrggbb. */
  brandLight: string;
}

/** Default PDF colours (Ventil green). */
const DEFAULT_BRAND = { brandColor: "#017363", brandLight: "#7fd1c2" } as const;
const EMPTY_COMPANY: Company = { name: "", siren: "", address: "", ...DEFAULT_BRAND };
export const LOGO_MAX_BYTES = 1024 * 1024;
export type LogoType = "image/png" | "image/jpeg";

export interface Logo {
  bytes: Uint8Array;
  type: LogoType;
}

/** One company in the switcher. */
export interface CompanySummary {
  id: number;
  name: string;
  legalForm: LegalForm;
}

const parseData = (data: string | null | undefined): Company => ({
  ...EMPTY_COMPANY,
  ...(data ? (JSON.parse(data) as Partial<Company>) : {}),
});

export function companyExists(id: number): boolean {
  return Number.isInteger(id) && !!getDb().prepare("SELECT 1 FROM companies WHERE id = ?").get(id);
}

/** Every company, oldest first, with its name and legal structure. */
export function listCompanies(): CompanySummary[] {
  const rows = getDb()
    .prepare("SELECT c.id, c.data, s.data AS settings FROM companies c LEFT JOIN settings s ON s.company_id = c.id ORDER BY c.id")
    .all() as { id: number; data: string; settings: string | null }[];
  return rows.map((r) => {
    const s = r.settings ? (JSON.parse(r.settings) as Partial<Settings>) : {};
    return { id: r.id, name: parseData(r.data).name, legalForm: isLegalForm(s.legalForm) ? s.legalForm : DEFAULT_SETTINGS.legalForm };
  });
}

/** The company to use for a cookie value: that company when it exists, else the first one. */
export function resolveCompany(cookie: string | undefined): number {
  const id = Number(cookie);
  if (cookie && companyExists(id)) return id;
  const first = getDb().prepare("SELECT id FROM companies ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  return first?.id ?? FIRST_COMPANY;
}

/** Creates a company with the default settings of its legal structure. Returns its id. */
export function createCompany(
  name: string,
  legalForm: LegalForm,
  brand: Partial<Pick<Company, "brandColor" | "brandLight">> = {},
  taxRegime?: "IS" | "IR",
): number {
  const d = getDb();
  let id = 0;
  d.transaction(() => {
    const data: Company = { ...EMPTY_COMPANY, ...brand, name: name.trim().slice(0, 120) };
    id = Number(d.prepare("INSERT INTO companies (data) VALUES (?)").run(JSON.stringify(data)).lastInsertRowid);
    const settings = withDefaults({ ...formDefaults(legalForm, taxRegime), firstExerciseEnd: 0 });
    d.prepare("INSERT INTO settings (company_id, data) VALUES (?, ?)").run(id, JSON.stringify(settings));
  })();
  return id;
}

/** Deletes a company and all its data. The last company cannot be deleted. */
export function deleteCompany(id: number): void {
  if (!companyExists(id)) return;
  if (listCompanies().length <= 1) throw new Error("The last company cannot be deleted");
  deleteCompanyData(id);
}

export function getCompany(id = cid()): Company {
  const row = getDb().prepare("SELECT data FROM companies WHERE id = ?").get(id) as { data: string } | undefined;
  return parseData(row?.data);
}

export function hasLogo(id = cid()): boolean {
  const row = getDb().prepare("SELECT logo IS NOT NULL AS has FROM companies WHERE id = ?").get(id) as { has: number } | undefined;
  return !!row?.has;
}

export function getLogo(id = cid()): Logo | null {
  const row = getDb().prepare("SELECT logo, logo_type FROM companies WHERE id = ?").get(id) as
    { logo: Buffer | null; logo_type: string | null } | undefined;
  if (!row?.logo || (row.logo_type !== "image/png" && row.logo_type !== "image/jpeg")) return null;
  return { bytes: new Uint8Array(row.logo), type: row.logo_type };
}

function ensureRow(id: number) {
  getDb().prepare("INSERT INTO companies (id, data) VALUES (?, '{}') ON CONFLICT(id) DO NOTHING").run(id);
}

export function saveCompany(c: Company): Company {
  const id = cid();
  ensureRow(id);
  getDb().prepare("UPDATE companies SET data = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(c), id);
  return getCompany(id);
}

/** Logo type from its first bytes (PNG or JPEG: what the PDFs can draw), else null. */
export function logoType(b: Uint8Array): LogoType | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return null;
}

export function saveLogo(bytes: Uint8Array | null): void {
  const id = cid();
  ensureRow(id);
  const type = bytes ? logoType(bytes) : null;
  getDb()
    .prepare("UPDATE companies SET logo = ?, logo_type = ?, updated_at = datetime('now') WHERE id = ?")
    .run(bytes && type ? Buffer.from(bytes) : null, type, id);
}

const HEX = /^#[0-9a-f]{6}$/;

/** Validates a company form; returns an error message or the cleaned value. */
export function parseCompany(v: unknown): Company | string {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "company must be an object";
  const o = v as Record<string, unknown>;
  const text = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  const siren = text(o.siren, 40);
  if (siren && !/^[0-9 ]+$/.test(siren)) return "SIREN / SIRET: digits only";
  const color = (x: unknown, fallback: string) => {
    const v = text(x, 7).toLowerCase();
    return HEX.test(v) ? v : fallback;
  };
  if (o.brandColor !== undefined && !HEX.test(text(o.brandColor, 7).toLowerCase())) return "brandColor: #rrggbb";
  if (o.brandLight !== undefined && !HEX.test(text(o.brandLight, 7).toLowerCase())) return "brandLight: #rrggbb";
  return {
    name: text(o.name, 120),
    siren,
    address: text(o.address, 300).replace(/\r/g, ""),
    brandColor: color(o.brandColor, DEFAULT_BRAND.brandColor),
    brandLight: color(o.brandLight, DEFAULT_BRAND.brandLight),
  };
}

/** A company name made safe for a file name on Windows, macOS and Linux (accents kept). */
export function fileSafe(name: string): string {
  return name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 80)
    .trim();
}

/**
 * Content-Disposition for a download. Plain ASCII only (accents folded: "Relevé" -> "Releve"): a UTF-8
 * filename* made Chromium fall back to "download" when tested, so the safe form is used everywhere.
 */
export function attachment(filename: string): string {
  const ascii = filename
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "");
  return `attachment; filename="${ascii}"`;
}
