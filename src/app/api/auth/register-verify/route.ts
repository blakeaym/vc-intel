import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { verifyRegistration, userCount } from "@/lib/auth/webauthn";
import { constantTimeEqual, createSession } from "@/lib/auth/session";
import { currentUser, setSessionCookie } from "@/lib/auth/current";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { challengeId?: string; response?: unknown; token?: string } | null;
  if (!body?.challengeId || !body.response) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const user = await currentUser();
  if (!user) {
    const expected = process.env.SETUP_TOKEN ?? "";
    if ((await userCount(db())) > 0 || expected.length < 24 || !body.token || !constantTimeEqual(body.token, expected)) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
  }
  try {
    const userId = await verifyRegistration(db(), body.challengeId, body.response as never, user?.id);
    if (!user) {
      const s = await createSession(db(), userId);
      await setSessionCookie(s.token, s.expiresAt);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
