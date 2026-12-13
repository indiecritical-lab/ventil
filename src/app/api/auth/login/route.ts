import { NextResponse } from "next/server";
import { acquireAttempt, attemptSucceeded } from "@/lib/server/login-brake";
import {
  DEVICE_COOKIE,
  DEVICE_MAX_AGE_SECONDS,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  authEnabled,
  checkPassword,
  cookieSecure,
  createDeviceToken,
  createSessionToken,
  readDeviceToken,
  safeNextPath,
} from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The address the reverse proxy saw: the last X-Forwarded-For entry, which the proxy appends itself.
 * Earlier entries come from the client and can be anything.
 */
function clientIp(req: Request): string {
  const forwarded = req.headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return forwarded?.at(-1) || req.headers.get("x-real-ip") || "local";
}

function cookieValue(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export async function POST(req: Request) {
  if (!authEnabled()) return NextResponse.json({ ok: true, redirect: "/" });

  const ip = clientIp(req);
  const device = await readDeviceToken(cookieValue(req, DEVICE_COOKIE));
  // Counted now, before anything is awaited, so parallel attempts cannot get past the limit.
  if (!acquireAttempt(ip, device)) {
    return NextResponse.json({ error: "Too many attempts. Try again in a few minutes." }, { status: 429 });
  }

  // A password form is tiny: refuse large bodies before parsing them.
  if (Number(req.headers.get("content-length") ?? 0) > 16 * 1024) {
    return NextResponse.json({ error: "Request too large" }, { status: 413 });
  }

  let password = "";
  let next: string | null = null;
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as { password?: unknown; next?: unknown };
    password = typeof body.password === "string" ? body.password : "";
    next = typeof body.next === "string" ? body.next : null;
  } else {
    const form = await req.formData().catch(() => null);
    password = String(form?.get("password") ?? "");
    next = form?.get("next") ? String(form.get("next")) : null;
  }

  if (!(await checkPassword(password))) {
    await new Promise((r) => setTimeout(r, 400));
    return NextResponse.json({ error: "Wrong password." }, { status: 401 });
  }

  attemptSucceeded(ip, device);
  const res = NextResponse.json({ ok: true, redirect: safeNextPath(next) });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(req),
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  res.cookies.set(DEVICE_COOKIE, device ? cookieValue(req, DEVICE_COOKIE)! : await createDeviceToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(req),
    path: "/api/auth",
    maxAge: DEVICE_MAX_AGE_SECONDS,
  });
  return res;
}
