"use client";

import { useEffect, useState } from "react";
import { primary } from "@/components/ui";
import { ApiError, api, crossAuth, postJson } from "@/lib/api";

export default function SignIn() {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signingUp = mode === "sign-up";

  // Already signed in: go straight to the app. The landing page's "Get started" links here with
  // #create, which opens the sign-up form.
  useEffect(() => {
    api<{ user: unknown } | null>("/auth/get-session")
      .then((s) => {
        if (s) crossAuth("/app");
        else if (location.hash === "#create") setMode("sign-up");
      })
      .catch(() => undefined);
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await postJson(signingUp ? "/auth/sign-up/email" : "/auth/sign-in/email", {
        email: form.get("email"),
        password: form.get("password"),
        ...(signingUp ? { name: form.get("name") } : {}),
      });
      crossAuth("/app");
    } catch (err) {
      setError(
        err instanceof ApiError && err.status < 500
          ? signingUp
            ? "That email may already have an account, or the password is under 8 characters."
            : "That email and password don't match an account."
          : "Couldn't reach the server. Try again in a moment.",
      );
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh bg-void p-2 sm:p-3">
      <main className="panel flex min-h-[calc(100dvh-1rem)] flex-col items-center justify-center rounded-[1.75rem] px-5 py-12 sm:min-h-[calc(100dvh-1.5rem)]">
        <div className="w-full max-w-sm">
          <div className="flex flex-col items-center text-center">
            <span className="orb size-16" />
            <h1 className="mt-6 text-4xl font-bold tracking-tight">What I Know</h1>
            <p className="mt-3 leading-relaxed text-pretty text-ink-soft">
              Ask questions of your own documents. Every answer shows the <span className="quote px-0.5 font-serif">exact words</span> it came from.
            </p>
          </div>

          <form
            onSubmit={submit}
            className="glass mt-10 flex flex-col gap-5 rounded-[1.4rem] p-6"
            aria-describedby={error ? "auth-error" : undefined}
          >
            <h2 className="text-lg font-bold">{signingUp ? "Create your account" : "Sign in"}</h2>
            {signingUp && (
              <label className={labelClass}>
                Name
                <input name="name" type="text" autoComplete="name" required className={field} />
              </label>
            )}
            <label className={labelClass}>
              Email
              <input name="email" id="email" type="email" autoComplete="username" required className={field} />
            </label>
            <label className={labelClass}>
              Password
              <input
                name="password"
                id={signingUp ? "new-password" : "current-password"}
                type="password"
                autoComplete={signingUp ? "new-password" : "current-password"}
                minLength={8}
                required
                className={field}
              />
              {signingUp && <span className="text-xs font-normal text-ink-soft">At least 8 characters.</span>}
            </label>
            {error && (
              <p id="auth-error" role="alert" className="text-sm text-alert">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className={`${primary} mt-1 py-2.5`}>
              {busy ? (signingUp ? "Creating account…" : "Signing in…") : signingUp ? "Create account" : "Sign in"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-ink-soft">
            {signingUp ? "Already have an account? " : "New here? "}
            <button
              type="button"
              className="font-semibold text-link underline underline-offset-2 hover:text-ink"
              onClick={() => {
                setMode(signingUp ? "sign-in" : "sign-up");
                setError("");
              }}
            >
              {signingUp ? "Sign in" : "Create an account"}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}

const labelClass = "flex flex-col gap-1.5 text-sm font-semibold";
const field =
  "rounded-xl border border-rule bg-white/[0.04] px-3.5 py-2.5 text-base font-normal outline-none focus-visible:border-glow/60 focus-visible:outline-none";
