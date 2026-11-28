import { redirect } from "next/navigation";
import { PasskeyButton } from "@/components/PasskeyButton";
import { currentUser } from "@/lib/auth/current";
import { devLoginAllowed } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function Login() {
  if (await currentUser()) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <div className="eyebrow">Private</div>
      <h1 className="mb-1 text-[28px]">vc-intel</h1>
      <p className="mb-6 text-[13px] text-ink-2">Sign in with the passkey on your device.</p>
      <PasskeyButton mode="login" />
      {devLoginAllowed() && (
        <form action="/api/auth/dev-login" method="post" className="mt-6 border-t border-rule pt-4">
          <p className="mb-2 text-[12px] text-ink-3">Local development only. Disabled in production.</p>
          <button className="h-8 w-full rounded-md border border-rule-2 text-[13px]">Dev sign-in</button>
        </form>
      )}
    </main>
  );
}
