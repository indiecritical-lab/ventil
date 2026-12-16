import { NextResponse } from "next/server";
import { RESTORE_MAX_BYTES, RestoreError, restoreBackup } from "@/lib/server/restore";

export const dynamic = "force-dynamic";

/**
 * POST /api/backup/restore: the backup file as the raw body. Optional header `X-Ventil-Key`: the
 * VENTIL_ENCRYPTION_KEY (or SESSION_SECRET, or .ventil-key content) of the install that made it, when
 * it is not this one's. Behind the password gate like every other route.
 */
export async function POST(req: Request) {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > RESTORE_MAX_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  try {
    const bytes = new Uint8Array(await req.arrayBuffer());
    const result = restoreBackup(bytes, { secret: req.headers.get("x-ventil-key") ?? undefined });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof RestoreError) {
      return NextResponse.json({ error: err.code }, { status: err.code === "too_large" ? 413 : 400 });
    }
    console.error("[ventil] restore failed:", err);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
