import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, authEnabled, verifySessionToken } from "@/lib/server/auth";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Paths reachable without a session.
const PUBLIC_PATHS = ["/login", "/api/auth/login", "/api/health"];

/**
 * Content Security Policy with a fresh nonce per request: only our own scripts (Next marks its own with
 * the nonce, read from the request header) and no connection to any other site, so injected markup
 * could neither run code nor send data out.
 */
function contentSecurityPolicy(nonce: string): string {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Lets the request through, with the CSP on the response and the nonce for the pages. */
function pass(req: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
  const csp = contentSecurityPolicy(nonce);
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export async function proxy(req: NextRequest) {
  // The session cookie is SameSite=Lax, which still lets a sibling subdomain post to us: refuse any
  // write that a browser says comes from another site or origin.
  if (!SAFE_METHODS.has(req.method) && isCrossSite(req)) {
    return NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });
  }

  if (!authEnabled()) return pass(req);

  const { pathname, search } = req.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return pass(req);
  }

  if (await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value)) {
    return pass(req);
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const next = encodeURIComponent(pathname + search);
  return NextResponse.redirect(new URL(`/login?next=${next}`, publicOrigin(req)));
}

/**
 * Origin as the browser sees it. Behind a reverse proxy the request reaches us
 * as http://<container>:3000, so prefer the X-Forwarded-* / Host headers.
 */
function publicOrigin(req: NextRequest): string {
  const first = (v: string | null) => v?.split(",")[0]?.trim() || null;
  const host = first(req.headers.get("x-forwarded-host")) ?? req.headers.get("host") ?? req.nextUrl.host;
  const proto = first(req.headers.get("x-forwarded-proto")) ?? req.nextUrl.protocol.replace(":", "");
  return `${proto}://${host}`;
}

function isCrossSite(req: NextRequest): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  if (site) return false;
  // Older browsers: compare hosts only, since a proxy may not forward the scheme.
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== new URL(publicOrigin(req)).host;
  } catch {
    return true;
  }
}

export const config = {
  // Everything except Next internals and static files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt|webmanifest)$).*)"],
};
