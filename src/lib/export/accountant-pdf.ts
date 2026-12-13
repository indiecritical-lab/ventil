import { accountantData } from "./accountant";
import { ACCOUNTANT_LABELS } from "../i18n/exports";
import type { Entry } from "../server/db";
import type { Lang } from "../i18n";
import type { Invoice } from "../server/invoices";
import { createReport, type ReportCompany } from "./pdf";
import type { Settings } from "../pockets";
import type { SavedMonth } from "./fec";

/**
 * The yearly accountant file as a PDF: same content as the Excel workbook, the
 * month by month figures turned so that months are columns. Layout in pdf.ts.
 */
export async function accountantPdf(
  entries: Entry[],
  invoices: Invoice[],
  settings: Settings,
  year: number,
  lang: Lang,
  company: ReportCompany = null,
  lineMonths: SavedMonth[] = [],
): Promise<Uint8Array> {
  const f = accountantData(entries, invoices, settings, year, lang, undefined, lineMonths);
  const title = ACCOUNTANT_LABELS[lang].fileTitle(year);
  const r = await createReport(title, title, lang, f.none, company);
  r.title(title, f.intro);
  const pick = (i: number) => f.summary.rows[i] as [string, number];
  // Revenue HT, profit (IS base), IS provisioned, and the last summary row: main account cash at year end
  // (or spendable cash generated when no month of the year is counted).
  r.kpis([pick(0), pick(11), pick(12), pick(f.summary.rows.length - 1)]);
  r.twoColumns(f.summary);
  r.section(f.monthsByItem, true);
  r.section(f.categories, true);
  r.section(f.accounts);
  r.section(f.assets);
  r.section(f.cca);
  r.section(f.invoices);
  return r.save(f.intro[0]);
}
