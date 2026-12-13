import { NextResponse } from "next/server";
import { getLines } from "@/lib/server/db";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/** GET /api/entries/lines?year=2026&month=11: the imported bank lines saved with that month (null if none). */
function handleGET(req: Request) {
  const url = new URL(req.url);
  const year = Number(url.searchParams.get("year"));
  const month = Number(url.searchParams.get("month"));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: "year and month are required" }, { status: 400 });
  }
  return NextResponse.json(getLines(year, month));
}

export const GET = scoped(handleGET);
