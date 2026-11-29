import { PasskeyButton } from "@/components/PasskeyButton";
import { db } from "@/db/client";
import { userCount } from "@/lib/auth/webauthn";

export const dynamic = "force-dynamic";

export default async function Setup({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const done = (await userCount(db())) > 0;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <h1 className="mb-1 text-[26px]">Set up your passkey</h1>
      {done ? (
        <p className="text-[13px] text-ink-2">An owner already exists. Sign in, then add more passkeys from Data and operations.</p>
      ) : !token ? (
        <p className="text-[13px] text-ink-2">Open this page with the setup token from the server environment: /setup?token=…</p>
      ) : (
        <>
          <p className="mb-6 text-[13px] text-ink-2">This creates the only account. The setup token stops working once a passkey exists.</p>
          <PasskeyButton mode="register" token={token} />
        </>
      )}
    </main>
  );
}
