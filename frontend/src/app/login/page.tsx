"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useState } from "react";
import { GoogleButton } from "@/components/GoogleButton";
import { Alert, AuthShell, Button, Field } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { AuthResponse } from "@/lib/types";

function LoginForm() {
  const { signIn } = useAuth();
  const router = useRouter();
  const next = useSearchParams().get("next") || "/dashboard";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const done = useCallback(
    async (res: AuthResponse) => {
      await signIn(res);
      router.replace(next);
    },
    [signIn, router, next],
  );

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await done(await api<AuthResponse>("/auth/login/", { method: "POST", json: Object.fromEntries(form) }));
    } catch (err) {
      setError(err instanceof ApiError ? err.field("non_field_errors") ?? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const google = useCallback(
    async (token: string) => {
      try {
        await done(await api<AuthResponse>("/auth/google/", { method: "POST", json: { token } }));
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Google sign-in failed.");
      }
    },
    [done],
  );

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your account." footer={<>New here? <Link href="/register" className="font-semibold text-emerald-700 hover:text-emerald-800">Create an account</Link></>}>
      <GoogleButton onCredential={google} />
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Email" name="email" type="email" required autoComplete="email" />
        <Field label="Password" name="password" type="password" required autoComplete="current-password" />
        <Button className="w-full" loading={busy}>Sign in</Button>
        <Link href="/forgot-password" className="block text-center text-sm text-slate-600">Forgot password?</Link>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
