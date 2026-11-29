"use client";

import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useState } from "react";

export function PasskeyButton({ mode, token }: { mode: "login" | "register"; token?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setErr(null);
    try {
      const post = (u: string, b: unknown) =>
        fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(async (r) => {
          const j = await r.json();
          if (!r.ok) throw new Error(j.error ?? "request failed");
          return j;
        });
      if (mode === "register") {
        const { options, challengeId } = await post("/api/auth/register-options", { token });
        const response = await startRegistration({ optionsJSON: options });
        await post("/api/auth/register-verify", { challengeId, response, token });
      } else {
        const { options, challengeId } = await post("/api/auth/login-options", {});
        const response = await startAuthentication({ optionsJSON: options });
        await post("/api/auth/login-verify", { challengeId, response });
      }
      window.location.href = "/";
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        onClick={go}
        disabled={busy}
        className="h-10 w-full rounded-md bg-ink px-4 text-[14px] font-medium text-paper hover:opacity-90 disabled:opacity-50"
      >
        {busy ? "Waiting for passkey…" : mode === "register" ? "Create passkey" : "Sign in with passkey"}
      </button>
      {err && (
        <p role="alert" className="mt-2 text-[12px] text-bad">
          {err}
        </p>
      )}
    </div>
  );
}
