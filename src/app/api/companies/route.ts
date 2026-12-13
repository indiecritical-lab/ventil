import { NextResponse } from "next/server";
import { backupNow } from "@/lib/server/backup";
import { companyExists, createCompany, deleteCompany, getCompany, listCompanies } from "@/lib/server/company";
import { currentCompanyId } from "@/lib/server/request";
import { isLegalForm } from "@/lib/legal-forms";
import { COMPANY_COOKIE } from "@/lib/server/scope";

export const dynamic = "force-dynamic";

const cookie = { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" as const };

/** GET /api/companies: the companies and the current one. */
export async function GET() {
  return NextResponse.json({ companies: listCompanies(), current: await currentCompanyId() });
}

/** POST { name, legalForm, taxRegime? }: creates a company (with its structure's default settings) and opens it. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { name?: unknown; legalForm?: unknown; taxRegime?: unknown } | null;
  const name = typeof b?.name === "string" ? b.name.trim() : "";
  if (!name) return NextResponse.json({ error: "name is required" }, { status: 400 });
  if (!isLegalForm(b?.legalForm)) return NextResponse.json({ error: "legalForm must be SARL, EURL, SAS, SASU or SCI" }, { status: 400 });
  if (b.taxRegime !== undefined && b.taxRegime !== "IS" && b.taxRegime !== "IR")
    return NextResponse.json({ error: "taxRegime must be IS or IR" }, { status: 400 });
  const id = createCompany(name, b.legalForm, {}, b.taxRegime as "IS" | "IR" | undefined);
  const res = NextResponse.json({ id, companies: listCompanies() });
  res.cookies.set(COMPANY_COOKIE, String(id), cookie);
  return res;
}

/** PUT { id }: switches to that company (cookie). */
export async function PUT(req: Request) {
  const b = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = Number(b?.id);
  if (!companyExists(id)) return NextResponse.json({ error: "unknown company" }, { status: 404 });
  const res = NextResponse.json({ id });
  res.cookies.set(COMPANY_COOKIE, String(id), cookie);
  return res;
}

/**
 * DELETE /api/companies?id=2&confirm=<company name>: deletes the company and all its data, after
 * writing today's backup of the whole database. The last company cannot be deleted.
 */
export async function DELETE(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = Number(q.get("id"));
  if (!companyExists(id)) return NextResponse.json({ error: "unknown company" }, { status: 404 });
  if (listCompanies().length <= 1) return NextResponse.json({ error: "last company", code: "last" }, { status: 409 });
  const name = getCompany(id).name;
  if ((q.get("confirm") ?? "").trim() !== name)
    return NextResponse.json({ error: "confirmation does not match the name", code: "confirm" }, { status: 400 });
  try {
    await backupNow({ force: true });
  } catch (e) {
    return NextResponse.json({ error: `backup failed, nothing deleted: ${e instanceof Error ? e.message : e}` }, { status: 500 });
  }
  deleteCompany(id);
  const res = NextResponse.json({ ok: true, companies: listCompanies() });
  if ((await currentCompanyId()) === id || !companyExists(await currentCompanyId())) res.cookies.delete(COMPANY_COOKIE);
  return res;
}
