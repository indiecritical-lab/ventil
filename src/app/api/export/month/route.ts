import { attachment, fileSafe, getCompany, getLogo } from "@/lib/server/company";
import { getEntry, getLines, getSettings, listEntries } from "@/lib/server/db";
import { DICTS } from "@/lib/i18n";
import { MONTHLY_LABELS } from "@/lib/i18n/exports";
import { getLang } from "@/lib/server/request";
import { monthlyPdf } from "@/lib/export/monthly-pdf";
import { monthReceipts, monthStatements } from "@/lib/bank/receipts";
import { scoped } from "@/lib/server/request";
import { fecData } from "@/lib/server/fec-data";
import { monthZip } from "@/lib/export/month-zip";

export const dynamic = "force-dynamic";

/**
 * GET /api/export/month?year=2026&month=11[&receipts=1]: the saved month's PDF for the accountant;
 * with receipts=1, the Qonto receipts of its imported lines are appended (downloaded once, then kept), then Qonto's bank statement of the month.
 * With format=zip: the archive of month-zip.ts (the same PDF, receipts appended when receipts=1, Qonto's statement, the month FEC,
 * one file per receipt and an index).
 */
async function handleGET(req: Request) {
  const q = new URL(req.url).searchParams;
  const year = Number(q.get("year"));
  const month = Number(q.get("month"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    return Response.json({ error: "year and month are required" }, { status: 400 });
  }
  const entry = getEntry(year, month);
  if (!entry) return Response.json({ error: "month not saved" }, { status: 404 });
  const lang = await getLang();
  const lines = getLines(year, month);
  const asZip = q.get("format") === "zip";
  const receipts = (asZip || q.get("receipts") === "1") && lines ? await monthReceipts(year, month, lines) : null;
  const company = getCompany();
  // Entry numbers of the month's FEC, shown next to each receipt in the PDF (they name the ZIP's files).
  const fec = fecData(year, month);
  const entryNums = Object.fromEntries(fec.ledger.entryList.map((e) => [e.txId, e.num]));
  const pdfReceipts = asZip && q.get("receipts") !== "1" ? null : receipts;
  // Qonto's statement: always in the ZIP, and in the PDF after the receipts when they are asked for.
  const statements = asZip || pdfReceipts ? await monthStatements(year, month) : null;
  const pdfStatements = pdfReceipts ? statements : null;
  const pdf = await monthlyPdf(
    entry,
    lines,
    listEntries(),
    getSettings(),
    lang,
    pdfReceipts,
    { ...company, logo: getLogo() },
    entryNums,
    pdfStatements,
  );
  const monthName = DICTS[lang].months[month - 1];
  const name = `${fileSafe(company.name) || "Ventil"} - ${MONTHLY_LABELS[lang].fileTitle(monthName, year)}.pdf`;
  if (asZip) {
    const txAccount = Object.fromEntries((lines?.txs ?? []).map((t) => [t.id, t.account]));
    const ym = `${year}-${String(month).padStart(2, "0")}`;
    const bytes = monthZip({
      ledger: fec.ledger,
      accountLength: fec.accountLength,
      pdf: { name, bytes: pdf },
      receipts,
      statements,
      ym,
      txAccount,
    });
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": attachment(name.replace(/\.pdf$/, ".zip")),
        "Cache-Control": "no-store",
      },
    });
  }
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": attachment(name), "Cache-Control": "no-store" },
  });
}

export const GET = scoped(handleGET);
