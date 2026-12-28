"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useState } from "react";
import { GoogleButton } from "@/components/GoogleButton";
import { Alert, AuthShell, Button, Field } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { AuthResponse } from "@/lib/types";

function RegisterForm() {
  const { signIn } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const invite = params.get("invite");
  const next = invite ? `/invite?token=${invite}` : "/dashboard";
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<AuthResponse>("/auth/register/", {
        method: "POST",
        json: Object.fromEntries(new FormData(e.currentTarget)),
      });
      await signIn(res);
      router.replace(next);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, { code: "error", message: "Something went wrong." }));
    } finally {
      setBusy(false);
    }
  }

  const google = useCallback(
    async (token: string) => {
      try {
        await signIn(await api<AuthResponse>("/auth/google/", { method: "POST", json: { token } }));
        router.replace(next);
      } catch (err) {
        if (err instanceof ApiError) setError(err);
      }
    },
    [signIn, router, next],
  );

  return (
    <AuthShell
      title="Create your account"
      subtitle="Start with a 14-day free trial. No card needed."
      footer={<>Already have an account? <Link href="/login" className="font-semibold text-emerald-700 hover:text-emerald-800">Sign in</Link></>}
    >
      <GoogleButton onCredential={google} />
      <form onSubmit={submit} className="space-y-4">
        {error && !error.body.fields && <Alert>{error.message}</Alert>}
        <Field label="Full name" name="full_name" autoComplete="name" error={error?.field("full_name")} />
        <Field label="Email" name="email" type="email" required defaultValue={params.get("email") ?? ""} error={error?.field("email")} />
        {!invite && <Field label="Business name" name="organization_name" error={error?.field("organization_name")} />}
        <Field label="Password" name="password" type="password" required minLength={8} autoComplete="new-password" error={error?.field("password") ?? error?.field("non_field_errors")} />
        <Button className="w-full" loading={busy}>Create account</Button>
      </form>
    </AuthShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
