import { NextResponse } from "next/server";
import { attachment } from "@/lib/server/company";
import { companyReceiptsDir } from "@/lib/bank/receipts";
import { ManualReceiptError, addManual, listManual, readManual, removeManual } from "@/lib/bank/manual-receipts";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/**
 * Receipts attached by hand to a month's bank lines (see manual-receipts.ts).
 *   GET    ?year=&month=                 { lines: { <line id>: [{ id, name, type, size }] } }
 *   GET    ?year=&month=&file=<id>       the file, as a download
 *   POST   ?year=&month=&line=<id>&name= raw PDF, JPEG or PNG body (10 MB at most) -> the new file's info
 *   DELETE ?year=&month=&line=<id>&file=<id>
 */
function monthOf(q: URLSearchParams): { year: number; month: number } | null {
  const year = Number(q.get("year"));
  const month = Number(q.get("month"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) return null;
  return { year, month };
}

const STATUS = { line: 400, empty: 400, too_large: 413, format: 415, too_many: 409, not_found: 404 } as const;

function failure(err: unknown) {
  if (err instanceof ManualReceiptError) return NextResponse.json({ error: err.code }, { status: STATUS[err.code] });
  console.error(`[receipts] ${err instanceof Error ? err.message : "error"}`);
  return NextResponse.json({ error: "error" }, { status: 500 });
}

function handleGET(req: Request) {
  const q = new URL(req.url).searchParams;
  const ym = monthOf(q);
  if (!ym) return NextResponse.json({ error: "year and month are required" }, { status: 400 });
  const file = q.get("file");
  if (file === null) return NextResponse.json({ lines: listManual(companyReceiptsDir(), ym.year, ym.month) });
  const kept = readManual(companyReceiptsDir(), ym.year, ym.month, file);
  if (!kept) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return new Response(new Uint8Array(kept.bytes), {
    headers: { "Content-Type": kept.meta.type, "Content-Disposition": attachment(kept.meta.name), "Cache-Control": "no-store" },
  });
}

async function handlePOST(req: Request) {
  const q = new URL(req.url).searchParams;
  const ym = monthOf(q);
  if (!ym) return NextResponse.json({ error: "year and month are required" }, { status: 400 });
  try {
    const bytes = new Uint8Array(await req.arrayBuffer());
    const meta = addManual(companyReceiptsDir(), ym.year, ym.month, q.get("line") ?? "", q.get("name") ?? "", bytes);
    return NextResponse.json({ file: meta });
  } catch (err) {
    return failure(err);
  }
}

function handleDELETE(req: Request) {
  const q = new URL(req.url).searchParams;
  const ym = monthOf(q);
  if (!ym) return NextResponse.json({ error: "year and month are required" }, { status: 400 });
  try {
    removeManual(companyReceiptsDir(), ym.year, ym.month, q.get("line") ?? "", q.get("file") ?? "");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return failure(err);
  }
}

export const GET = scoped(handleGET);
export const POST = scoped(handlePOST);
export const DELETE = scoped(handleDELETE);
