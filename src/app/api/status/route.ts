import { NextResponse } from "next/server";
import { runHealthChecks } from "@/lib/server/health";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/**
 * GET /api/status: health check of the setup (backups, database, password, Qonto keys, linked pockets,
 * settings, saved months). Behind the login, unlike the bare /api/health liveness probe.
 */
async function handleGET() {
  return NextResponse.json(await runHealthChecks(), { headers: { "Cache-Control": "no-store" } });
}

export const GET = scoped(handleGET);
