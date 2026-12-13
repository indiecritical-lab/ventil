import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Unauthenticated liveness probe used by the Docker HEALTHCHECK.
export function GET() {
  return NextResponse.json({ ok: true });
}
