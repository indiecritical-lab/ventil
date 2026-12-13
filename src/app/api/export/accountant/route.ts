import { accountantWorkbook } from "@/lib/export/accountant";
import { accountantPdf } from "@/lib/export/accountant-pdf";
import { ACCOUNTANT_LABELS } from "@/lib/i18n/exports";
import { getSettings, listEntries, listLines } from "@/lib/server/db";
import { listInvoices } from "@/lib/server/invoices";
import { attachment, fileSafe, getCompany, getLogo } from "@/lib/server/company";
import { getLang } from "@/lib/server/request";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/** GET /api/export/accountant?year=2026[&format=pdf]: the year's file for the accountant (.xlsx, or .pdf). */
async function handleGET(req: Request) {
  const year = Number(new URL(req.url).searchParams.get("year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return Response.json({ error: "year is required" }, { status: 400 });
  const lang = await getLang();
  const company = getCompany();
  const base = `${fileSafe(company.name) || "Ventil"} - ${ACCOUNTANT_LABELS[lang].fileTitle(year)}`;
  const lineMonths = listLines(`${year}-01`, `${year}-12`);
  if (new URL(req.url).searchParams.get("format") === "pdf") {
    const pdf = await accountantPdf(listEntries(), listInvoices(), getSettings(), year, lang, { ...company, logo: getLogo() }, lineMonths);
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": attachment(`${base}.pdf`), "Cache-Control": "no-store" },
    });
  }
  const buf = await accountantWorkbook(listEntries(), listInvoices(), getSettings(), year, lang, company, lineMonths);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": attachment(`${base}.xlsx`),
      "Cache-Control": "no-store",
    },
  });
}

export const GET = scoped(handleGET);
