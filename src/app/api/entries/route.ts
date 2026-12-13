import { NextResponse } from "next/server";
import { AssetsExceedError, CcaOverdrawnError, deleteEntry, listEntries, upsertEntry } from "@/lib/server/db";
import { parseLines, parseMonthInput } from "@/lib/validate";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/** GET /api/entries: all saved months, oldest first. */
function handleGET() {
  return NextResponse.json(listEntries());
}

/** POST /api/entries: save (insert or replace) one month with the current settings. Returns the full list. */
async function handlePOST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = parseMonthInput(body);
  if (typeof parsed === "string") return NextResponse.json({ error: parsed }, { status: 400 });
  const lines = parseLines((body as Record<string, unknown>).lines);
  if (typeof lines === "string") return NextResponse.json({ error: lines }, { status: 400 });
  try {
    upsertEntry(parsed.input, { note: parsed.note, lines });
  } catch (err) {
    if (err instanceof CcaOverdrawnError)
      return NextResponse.json({ error: err.message, code: "cca_overdrawn", available: err.available }, { status: 400 });
    if (err instanceof AssetsExceedError) return NextResponse.json({ error: err.message, code: "assets_exceed" }, { status: 400 });
    throw err;
  }
  return NextResponse.json(listEntries());
}

/** DELETE /api/entries?year=2026&month=12. Returns the full list. */
function handleDELETE(req: Request) {
  const url = new URL(req.url);
  const year = Number(url.searchParams.get("year"));
  const month = Number(url.searchParams.get("month"));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: "year and month are required" }, { status: 400 });
  }
  deleteEntry(year, month);
  return NextResponse.json(listEntries());
}

export const GET = scoped(handleGET);
export const POST = scoped(handlePOST);
export const DELETE = scoped(handleDELETE);
