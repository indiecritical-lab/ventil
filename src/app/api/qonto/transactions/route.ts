import { NextResponse } from "next/server";
import { QontoError, fetchMonth, qontoEnabled } from "@/lib/bank/qonto";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/**
 * GET /api/qonto/transactions?year=2026&month=12
 * Read-only: lists the month's settled Qonto transactions. Nothing is stored.
 */
async function handleGET(req: Request) {
  if (!qontoEnabled()) return NextResponse.json({ error: "Qonto is not configured", code: "disabled" }, { status: 404 });
  const url = new URL(req.url);
  const year = Number(url.searchParams.get("year"));
  const month = Number(url.searchParams.get("month"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: "year and month are required" }, { status: 400 });
  }
  try {
    // Receipt download links and ids stay on the server.
    const { accounts, transactions, until } = await fetchMonth(year, month);
    return NextResponse.json({ accounts, transactions, until: until ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof QontoError) {
      // Log the code only: never the request, its headers or the key.
      console.error(`[qonto] ${err.message}`);
      return NextResponse.json({ error: err.message, code: err.code }, { status: 502 });
    }
    console.error("[qonto] unexpected error");
    return NextResponse.json({ error: "Qonto request failed", code: "unavailable" }, { status: 502 });
  }
}

export const GET = scoped(handleGET);
