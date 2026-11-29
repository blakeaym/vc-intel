import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate: no session cookie, no page. The full database check happens in every
 * protected layout, server action and route handler (requireUser), so a forged cookie gets nothing.
 */
const PUBLIC = ["/login", "/setup", "/api/auth/", "/manifest.webmanifest", "/icon.svg"];

export default function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (PUBLIC.some((p) => path === p || path.startsWith(p))) return NextResponse.next();
  if (!req.cookies.get("vci_session")?.value) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", req.nextUrl));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
