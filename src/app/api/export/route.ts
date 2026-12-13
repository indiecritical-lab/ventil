import { getSettings, listEntries } from "@/lib/server/db";
import { entriesToCsv } from "@/lib/export/csv";
import { getLang } from "@/lib/server/request";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/** GET /api/export: history as CSV (French Excel format). */
async function handleGET() {
  const lang = await getLang();
  const date = new Date().toISOString().slice(0, 10);
  return new Response(entriesToCsv(listEntries(), lang, getSettings().ccaOpening), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ventil-${lang === "fr" ? "historique" : "history"}-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

export const GET = scoped(handleGET);
