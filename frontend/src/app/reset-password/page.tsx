"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Alert, AuthShell, Button, Field } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/auth/password/reset/confirm/", { method: "POST", json: { token, password: new FormData(e.currentTarget).get("password") } });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? Object.values(err.body.fields ?? {}).flat()[0] ?? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Choose a new password">
      {done ? (
        <Alert kind="success">
          Password updated. <Link href="/login" className="underline">Sign in</Link>
        </Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <Field label="New password" name="password" type="password" required minLength={8} autoComplete="new-password" />
          <Button className="w-full" loading={busy}>Save password</Button>
        </form>
      )}
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
