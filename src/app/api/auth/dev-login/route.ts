import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { createSession, devLoginAllowed } from "@/lib/auth/session";
import { setSessionCookie } from "@/lib/auth/current";

/** Local design review only. Refused in production and unless ALLOW_DEV_LOGIN=1. */
export async function POST(req: Request) {
  if (!devLoginAllowed()) return NextResponse.json({ error: "not available" }, { status: 404 });
  const host = new URL(req.url).hostname;
  if (host !== "localhost" && host !== "127.0.0.1") return NextResponse.json({ error: "local only" }, { status: 403 });
  let [u] = await db().select().from(users).limit(1);
  if (!u) [u] = await db().insert(users).values({ displayName: "Owner (dev)" }).returning();
  const s = await createSession(db(), u!.id);
  await setSessionCookie(s.token, s.expiresAt);
  return NextResponse.redirect(new URL("/", req.url), 303);
}
