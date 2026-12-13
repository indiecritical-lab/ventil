import { NextResponse } from "next/server";
import { getCompany, hasLogo, parseCompany, saveCompany } from "@/lib/server/company";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/** GET /api/company: name, SIREN, address and whether a logo is set. PUT saves the text fields. */
function handleGET() {
  return NextResponse.json({ ...getCompany(), logo: hasLogo() });
}

async function handlePUT(req: Request) {
  const c = parseCompany(await req.json().catch(() => null));
  if (typeof c === "string") return NextResponse.json({ error: c }, { status: 400 });
  return NextResponse.json({ ...saveCompany(c), logo: hasLogo() });
}

export const GET = scoped(handleGET);
export const PUT = scoped(handlePUT);
