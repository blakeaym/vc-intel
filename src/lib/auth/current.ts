import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { SESSION_COOKIE, validateSession } from "./session";

/** Full check against the database. Call from every protected page, action and route handler. */
export async function currentUser() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return validateSession(db(), token);
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    expires: expiresAt,
  });
}
