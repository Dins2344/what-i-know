"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, postJson } from "@/lib/api";

export default function SignIn() {
  const router = useRouter();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signingUp = mode === "sign-up";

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
      router.replace("/");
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
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6 py-12">
      <h1 className="font-serif text-4xl font-semibold tracking-tight">What I Know</h1>
      <p className="mt-3 text-ink-soft">
        Ask questions of your own documents. Every answer shows the <span className="quote px-0.5">exact words</span> it came from.
      </p>

      <form onSubmit={submit} className="mt-10 flex flex-col gap-5" aria-describedby={error ? "auth-error" : undefined}>
        <h2 className="text-lg font-semibold">{signingUp ? "Create your account" : "Sign in"}</h2>
        {signingUp && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Name
            <input name="name" type="text" autoComplete="name" required className={field} />
          </label>
        )}
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Email
          <input name="email" id="email" type="email" autoComplete="username" required className={field} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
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
        <button type="submit" disabled={busy} className="rounded bg-ink px-4 py-2.5 font-semibold text-white disabled:opacity-60">
          {busy ? (signingUp ? "Creating account…" : "Signing in…") : signingUp ? "Create account" : "Sign in"}
        </button>
      </form>

      <p className="mt-6 text-sm text-ink-soft">
        {signingUp ? "Already have an account? " : "New here? "}
        <button
          type="button"
          className="font-semibold text-link underline underline-offset-2"
          onClick={() => {
            setMode(signingUp ? "sign-in" : "sign-up");
            setError("");
          }}
        >
          {signingUp ? "Sign in" : "Create an account"}
        </button>
      </p>
    </main>
  );
}

const field = "rounded border border-rule bg-sheet px-3 py-2 text-base font-normal";
