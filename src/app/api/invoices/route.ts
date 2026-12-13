import { NextResponse } from "next/server";
import { addInvoice, deleteInvoice, listInvoices, updateInvoice } from "@/lib/server/invoices";
import { parseInvoice } from "@/lib/validate";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

const idOf = (req: Request) => {
  const id = Number(new URL(req.url).searchParams.get("id"));
  return Number.isInteger(id) && id > 0 ? id : null;
};

/** GET /api/invoices: all invoices (unpaid first). */
function handleGET() {
  return NextResponse.json(listInvoices());
}

/** POST /api/invoices: add one. Returns the full list. */
async function handlePOST(req: Request) {
  const parsed = parseInvoice(await req.json().catch(() => null));
  if (typeof parsed === "string") return NextResponse.json({ error: parsed }, { status: 400 });
  addInvoice(parsed);
  return NextResponse.json(listInvoices());
}

/** PUT /api/invoices?id=3: replace one (e.g. set paidOn when collected). Returns the full list. */
async function handlePUT(req: Request) {
  const id = idOf(req);
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  const parsed = parseInvoice(await req.json().catch(() => null));
  if (typeof parsed === "string") return NextResponse.json({ error: parsed }, { status: 400 });
  if (!updateInvoice(id, parsed)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(listInvoices());
}

/** DELETE /api/invoices?id=3. Returns the full list. */
function handleDELETE(req: Request) {
  const id = idOf(req);
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  deleteInvoice(id);
  return NextResponse.json(listInvoices());
}

export const GET = scoped(handleGET);
export const POST = scoped(handlePOST);
export const PUT = scoped(handlePUT);
export const DELETE = scoped(handleDELETE);
