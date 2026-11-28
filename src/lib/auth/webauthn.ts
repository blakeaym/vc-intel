/**
 * Passkeys (WebAuthn) for a single owner. Registration of the first passkey requires the
 * SETUP_TOKEN from the server environment; later passkeys can only be added while signed in.
 */
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type AuthenticatorTransport,
} from "@simplewebauthn/server";
import { and, eq, gt, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { authChallenges, passkeys, users } from "@/db/schema";

const rp = () => ({
  rpID: process.env.RP_ID ?? "localhost",
  origin: process.env.APP_ORIGIN ?? "http://localhost:3000",
  rpName: "vc-intel",
});

async function storeChallenge(d: DB, challenge: string, purpose: string) {
  const [row] = await d
    .insert(authChallenges)
    .values({ challenge, purpose, expiresAt: new Date(Date.now() + 5 * 60_000) })
    .returning();
  return row!.id;
}

async function takeChallenge(d: DB, id: string, purpose: string) {
  const [row] = await d
    .delete(authChallenges)
    .where(and(eq(authChallenges.id, id), eq(authChallenges.purpose, purpose), gt(authChallenges.expiresAt, new Date())))
    .returning();
  if (!row) throw new Error("challenge expired or unknown");
  return row.challenge;
}

export async function userCount(d: DB) {
  const [r] = await d.select({ n: sql<number>`count(*)::int` }).from(users);
  return r?.n ?? 0;
}

export async function registrationOptions(d: DB, existingUserId?: string) {
  const { rpID, rpName } = rp();
  const existing = existingUserId ? await d.select().from(passkeys).where(eq(passkeys.userId, existingUserId)) : [];
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: "owner",
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: (p.transports ?? []) as AuthenticatorTransport[] })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  const challengeId = await storeChallenge(d, options.challenge, "register");
  return { options, challengeId };
}

export async function verifyRegistration(d: DB, challengeId: string, response: RegistrationResponseJSON, existingUserId?: string) {
  const { rpID, origin } = rp();
  const expectedChallenge = await takeChallenge(d, challengeId, "register");
  const v = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  if (!v.verified || !v.registrationInfo) throw new Error("passkey registration failed");
  const cred = v.registrationInfo.credential;
  return d.transaction(async (tx) => {
    let userId = existingUserId;
    if (!userId) {
      const [{ n } = { n: 0 }] = await tx.select({ n: sql<number>`count(*)::int` }).from(users);
      if (n > 0) throw new Error("owner already exists; sign in to add another passkey");
      const [u] = await tx.insert(users).values({ displayName: "Owner" }).returning();
      userId = u!.id;
    }
    await tx.insert(passkeys).values({
      id: cred.id,
      userId,
      publicKey: Buffer.from(cred.publicKey).toString("base64url"),
      counter: cred.counter,
      transports: cred.transports ?? [],
    });
    return userId;
  });
}

export async function authenticationOptions(d: DB) {
  const options = await generateAuthenticationOptions({ rpID: rp().rpID, userVerification: "required" });
  const challengeId = await storeChallenge(d, options.challenge, "login");
  return { options, challengeId };
}

export async function verifyAuthentication(d: DB, challengeId: string, response: AuthenticationResponseJSON) {
  const { rpID, origin } = rp();
  const expectedChallenge = await takeChallenge(d, challengeId, "login");
  const [pk] = await d.select().from(passkeys).where(eq(passkeys.id, response.id));
  if (!pk) throw new Error("unknown passkey");
  const v = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
    credential: {
      id: pk.id,
      publicKey: new Uint8Array(Buffer.from(pk.publicKey, "base64url")),
      counter: pk.counter,
      transports: (pk.transports ?? []) as AuthenticatorTransport[],
    },
  });
  if (!v.verified) throw new Error("passkey verification failed");
  await d.update(passkeys).set({ counter: v.authenticationInfo.newCounter, lastUsedAt: new Date() }).where(eq(passkeys.id, pk.id));
  return pk.userId;
}
