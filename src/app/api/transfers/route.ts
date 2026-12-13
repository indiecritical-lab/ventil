import { NextResponse } from "next/server";
import { listTransfers, setTransfer, type TransferPocket } from "@/lib/server/db";
import { scoped } from "@/lib/server/request";
import { round2 } from "@/lib/money";
import { POCKETS } from "@/lib/planning/balances";

export const dynamic = "force-dynamic";

const int = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v !== "" ? Number(v) : NaN);

/** GET /api/transfers[?year=2026[&month=12]]: transfers to the pockets ticked as done. */
function handleGET(req: Request) {
  const url = new URL(req.url);
  const year = int(url.searchParams.get("year") ?? "");
  const month = int(url.searchParams.get("month") ?? "");
  return NextResponse.json(listTransfers(Number.isInteger(year) ? year : undefined, Number.isInteger(month) ? month : undefined));
}

/** PUT /api/transfers {year, month, pocket, done, amount}: ticks or unticks one transfer. Returns the month's list. */
async function handlePUT(req: Request) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: "JSON body expected" }, { status: 400 });
  const year = int(b.year);
  const month = int(b.month);
  const pocket = b.pocket as TransferPocket;
  const amount = int(b.amount);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return NextResponse.json({ error: "Invalid year" }, { status: 400 });
  if (!Number.isInteger(month) || month < 1 || month > 12) return NextResponse.json({ error: "Invalid month" }, { status: 400 });
  if (!POCKETS.includes(pocket)) return NextResponse.json({ error: "Invalid pocket" }, { status: 400 });
  if (b.done && !(Number.isFinite(amount) && amount >= 0 && amount < 1e9))
    return NextResponse.json({ error: "Invalid amount" }, { status: 400 });
  return NextResponse.json(setTransfer(year, month, pocket, b.done ? { amount: round2(amount) } : null));
}

export const GET = scoped(handleGET);
export const PUT = scoped(handlePUT);
