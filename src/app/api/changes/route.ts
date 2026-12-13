import { NextResponse } from "next/server";
import { listChanges } from "@/lib/server/db";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/** GET /api/changes[?year=2026&month=3][&limit=50]: saves and deletes of months, newest first. */
function handleGET(req: Request) {
  const url = new URL(req.url);
  const num = (k: string) => {
    const v = url.searchParams.get(k);
    return v === null || v === "" || !Number.isInteger(Number(v)) ? undefined : Number(v);
  };
  const limit = Math.min(Math.max(num("limit") ?? 200, 1), 1000);
  return NextResponse.json(listChanges({ year: num("year"), month: num("month"), limit }));
}

export const GET = scoped(handleGET);
