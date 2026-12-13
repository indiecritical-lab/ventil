import { NextResponse } from "next/server";
import { LOGO_MAX_BYTES, getLogo, logoType, saveLogo } from "@/lib/server/company";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/** GET: the logo (for the settings preview). POST: raw PNG or JPEG body, at most 1 MB. DELETE: removes it. */
function handleGET() {
  const logo = getLogo();
  if (!logo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(logo.bytes), { headers: { "Content-Type": logo.type, "Cache-Control": "no-store" } });
}

async function handlePOST(req: Request) {
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length) return NextResponse.json({ error: "empty file" }, { status: 400 });
  if (bytes.length > LOGO_MAX_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  if (!logoType(bytes)) return NextResponse.json({ error: "format" }, { status: 415 });
  saveLogo(bytes);
  return NextResponse.json({ ok: true });
}

function handleDELETE() {
  saveLogo(null);
  return NextResponse.json({ ok: true });
}

export const GET = scoped(handleGET);
export const POST = scoped(handlePOST);
export const DELETE = scoped(handleDELETE);
