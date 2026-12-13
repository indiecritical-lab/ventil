import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { BACKUP_DIR, backupKeep, backupNow, isBackupName, listBackups } from "@/lib/server/backup";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/** GET /api/backup: the backups on disk. GET /api/backup?file=ventil-2026-12-10.db downloads one. */
function handleGET(req: Request) {
  const file = new URL(req.url).searchParams.get("file");
  if (file !== null) {
    if (!isBackupName(file)) return NextResponse.json({ error: "Invalid file name" }, { status: 400 });
    const full = path.join(BACKUP_DIR, file);
    if (!fs.existsSync(/*turbopackIgnore: true*/ full)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new Response(fs.readFileSync(/*turbopackIgnore: true*/ full), {
      headers: {
        "Content-Type": "application/vnd.sqlite3",
        "Content-Disposition": `attachment; filename="${file}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.json({ dir: BACKUP_DIR, keep: backupKeep(), backups: listBackups() });
}

/** POST /api/backup: writes (or rewrites) today's backup now. Returns the list. */
async function handlePOST() {
  try {
    await backupNow({ force: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Backup failed" }, { status: 500 });
  }
  return NextResponse.json({ dir: BACKUP_DIR, keep: backupKeep(), backups: listBackups() });
}

export const GET = scoped(handleGET);
export const POST = scoped(handlePOST);
