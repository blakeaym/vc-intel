/**
 * Server-side sessions. The cookie holds a random token; the database stores only its hash,
 * so a database leak does not yield usable sessions. Sessions expire and can be revoked.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { DB } from "@/db/client";
import { sessions, users } from "@/db/schema";
import { sha256 } from "@/lib/text";

export const SESSION_COOKIE = "vci_session";
export const SESSION_TTL_DAYS = 30;

export async function createSession(d: DB, userId: string, now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_TTL_DAYS * 86400_000);
  await d.insert(sessions).values({ tokenHash: sha256(token), userId, expiresAt, createdAt: now });
  return { token, expiresAt };
}

export async function validateSession(d: DB, token: string | undefined | null, now = new Date()) {
  if (!token || token.length < 32 || token.length > 128) return null;
  const [row] = await d
    .select({ user: users, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, now), isNull(sessions.revokedAt)));
  return row?.user ?? null;
}

export async function revokeSession(d: DB, token: string) {
  await d.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.tokenHash, sha256(token)));
}

export function constantTimeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Dev login is refused in production regardless of configuration. */
export function devLoginAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== "production" && env.ALLOW_DEV_LOGIN === "1";
}
