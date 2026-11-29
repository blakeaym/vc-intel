import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { authenticationOptions } from "@/lib/auth/webauthn";

export async function POST() {
  return NextResponse.json(await authenticationOptions(db()));
}
