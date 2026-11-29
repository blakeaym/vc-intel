import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { registrationOptions, userCount } from "@/lib/auth/webauthn";
import { constantTimeEqual } from "@/lib/auth/session";
import { currentUser } from "@/lib/auth/current";

export async function POST(req: Request) {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  const user = await currentUser();
  if (!user) {
    const expected = process.env.SETUP_TOKEN ?? "";
    if ((await userCount(db())) > 0) return NextResponse.json({ error: "owner exists; sign in to add a passkey" }, { status: 403 });
    if (expected.length < 24 || !token || !constantTimeEqual(token, expected)) {
      return NextResponse.json({ error: "invalid setup token" }, { status: 403 });
    }
  }
  return NextResponse.json(await registrationOptions(db(), user?.id));
}
