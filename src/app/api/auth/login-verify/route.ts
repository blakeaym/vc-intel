import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { verifyAuthentication } from "@/lib/auth/webauthn";
import { createSession } from "@/lib/auth/session";
import { setSessionCookie } from "@/lib/auth/current";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { challengeId?: string; response?: unknown } | null;
  if (!body?.challengeId || !body.response) return NextResponse.json({ error: "bad request" }, { status: 400 });
  try {
    const userId = await verifyAuthentication(db(), body.challengeId, body.response as never);
    const s = await createSession(db(), userId);
    await setSessionCookie(s.token, s.expiresAt);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "sign-in failed" }, { status: 401 });
  }
}
