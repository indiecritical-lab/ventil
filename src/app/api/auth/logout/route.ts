import { NextResponse } from "next/server";
import { SESSION_COOKIE, cookieSecure, readSessionToken } from "@/lib/server/auth";
import { revokeAllSessions, revokeSession } from "@/lib/server/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/logout: signs this session out for good (a copy of its cookie stops working too).
 * POST { everywhere: true }: signs out every session on every device.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { everywhere?: unknown } | null;
  const cookie = req.headers
    .get("cookie")
    ?.split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  try {
    if (body?.everywhere === true) revokeAllSessions();
    else {
      const token = await readSessionToken(cookie);
      if (token) revokeSession(token.nonce, token.expires);
    }
  } catch (err) {
    console.error(`[auth] sign-out could not be recorded: ${err instanceof Error ? err.message : err}`);
    return NextResponse.json({ error: "Sign-out could not be saved" }, { status: 500 });
  }
  const res = NextResponse.json({ ok: true, redirect: "/login" });
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(req),
    path: "/",
    maxAge: 0,
  });
  return res;
}
