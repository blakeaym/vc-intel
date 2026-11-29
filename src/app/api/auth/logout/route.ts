import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db } from "@/db/client";
import { revokeSession, SESSION_COOKIE } from "@/lib/auth/session";

export async function POST(req: Request) {
  const jar = await cookies();
  const t = jar.get(SESSION_COOKIE)?.value;
  if (t) await revokeSession(db(), t);
  jar.delete(SESSION_COOKIE);
  return NextResponse.redirect(new URL("/login", req.url), 303);
}
