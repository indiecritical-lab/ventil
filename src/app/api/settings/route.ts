import { NextResponse } from "next/server";
import { getSettings, saveSettings } from "@/lib/server/db";
import { parseSettingsPatch } from "@/lib/validate";
import { scoped } from "@/lib/server/request";

export const dynamic = "force-dynamic";

function handleGET() {
  return NextResponse.json(getSettings());
}

async function handlePUT(req: Request) {
  const patch = parseSettingsPatch(await req.json().catch(() => null));
  if (typeof patch === "string") return NextResponse.json({ error: patch }, { status: 400 });
  return NextResponse.json(saveSettings(patch));
}

export const GET = scoped(handleGET);
export const PUT = scoped(handlePUT);
