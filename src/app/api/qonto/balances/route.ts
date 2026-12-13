import { NextResponse } from "next/server";
import { QontoError, fetchBalances, qontoEnabled } from "@/lib/bank/qonto";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/**
 * GET /api/qonto/balances: read-only list of the organization's active accounts and balances.
 * Served from a short server-side cache; `?refresh=1` asks for a reading at most 15 seconds old.
 */
async function handleGET(req: Request) {
  const fresh = new URL(req.url).searchParams.get("refresh") === "1";
  if (!qontoEnabled()) return NextResponse.json({ error: "Qonto is not configured", code: "disabled" }, { status: 404 });
  try {
    return NextResponse.json({ accounts: await fetchBalances({ fresh }) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof QontoError) {
      console.error(`[qonto] ${err.message}`);
      return NextResponse.json({ error: err.message, code: err.code }, { status: 502 });
    }
    console.error("[qonto] unexpected error");
    return NextResponse.json({ error: "Qonto request failed", code: "unavailable" }, { status: 502 });
  }
}

export const GET = scoped(handleGET);
