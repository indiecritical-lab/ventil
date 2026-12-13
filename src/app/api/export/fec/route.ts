import { fecFile, fecFileName, latin9 } from "@/lib/export/fec";
import { attachment } from "@/lib/server/company";
import { fecData } from "@/lib/server/fec-data";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/**
 * GET /api/export/fec?year=2026[&month=11]: the bank journal of the year's (or one month's) imported
 * lines as a FEC file (SIRENFECAAAAMMJJ.txt, or SIRENFECAAAAMMJJ_11.txt for one month), in ISO 8859-15.
 * With &info=1, what the file would hold (JSON), for the export buttons.
 */
function handleGET(req: Request) {
  const q = new URL(req.url).searchParams;
  const year = Number(q.get("year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return Response.json({ error: "year is required" }, { status: 400 });
  const month = q.has("month") ? Number(q.get("month")) : null;
  if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12))
    return Response.json({ error: "month must be 1 to 12" }, { status: 400 });
  const d = fecData(year, month);
  const fileName = fecFileName(d.siren || "000000000", `${d.closingYear}-12-31`, month);
  if (q.get("info") === "1") {
    return Response.json({
      from: d.from,
      to: d.to,
      siren: d.siren.length === 9,
      savedMonths: d.months.length,
      entries: d.ledger.entries,
      monthsWithoutLines: d.ledger.monthsWithoutLines,
      fileName,
    });
  }
  if (d.siren.length !== 9)
    return Response.json(
      { error: "siren", message: "Le SIREN de la société est requis pour nommer le FEC (Paramètres)." },
      { status: 400 },
    );
  return new Response(new Uint8Array(latin9(fecFile(d.ledger, d.accountLength))), {
    headers: {
      "Content-Type": "text/plain; charset=iso-8859-15",
      "Content-Disposition": attachment(fileName),
      "Cache-Control": "no-store",
    },
  });
}

export const GET = scoped(handleGET);
