import { NextResponse } from "next/server";
import { scoped } from "@/lib/server/request";
import { QontoError, fetchOrganizationName } from "@/lib/bank/qonto";
import { qontoKeysStatus, saveQontoKeys } from "@/lib/bank/qonto-keys";

export const dynamic = "force-dynamic";

/** GET: the current company's Qonto keys status (login, IBAN filter, whether a secret is set; never the secret). */
function handleGET() {
  return NextResponse.json(qontoKeysStatus());
}

/**
 * PUT { login, secret, ibans }: saves the keys (encrypted; an empty secret keeps the stored one), then
 * reads the organization once to test them. The answer says whether the test worked.
 */
async function handlePUT(req: Request) {
  const b = (await req.json().catch(() => null)) as { login?: unknown; secret?: unknown; ibans?: unknown } | null;
  if (!b || typeof b !== "object") return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const status = saveQontoKeys({ login: str(b.login), secret: str(b.secret), ibans: str(b.ibans) ?? "" });
  if (typeof status === "string") return NextResponse.json({ error: status }, { status: 400 });
  try {
    const name = await fetchOrganizationName();
    return NextResponse.json({ ...status, test: { ok: true, name } });
  } catch (e) {
    const msg = e instanceof QontoError ? `${e.code}${e.status ? ` (${e.status})` : ""}${e.detail ? `: ${e.detail}` : ""}` : "unavailable";
    return NextResponse.json({ ...status, test: { ok: false, error: msg } });
  }
}

/** DELETE: removes the current company's keys. */
function handleDELETE() {
  saveQontoKeys({ clear: true });
  return NextResponse.json(qontoKeysStatus());
}

export const GET = scoped(handleGET);
export const PUT = scoped(handlePUT);
export const DELETE = scoped(handleDELETE);
