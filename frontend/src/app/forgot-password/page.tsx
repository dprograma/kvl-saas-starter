"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, AuthShell, Button, Field } from "@/components/ui";
import { api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    await api("/auth/password/reset/", { method: "POST", json: Object.fromEntries(new FormData(e.currentTarget)) }).catch(() => {});
    setSent(true);
    setBusy(false);
  }

  return (
    <AuthShell title="Reset your password" footer={<Link href="/login" className="font-semibold text-emerald-700 hover:text-emerald-800">Back to sign in</Link>}>
      {sent ? (
        <Alert kind="success">If that email has an account, a reset link is on its way.</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email" name="email" type="email" required />
          <Button className="w-full" loading={busy}>Send reset link</Button>
        </form>
      )}
    </AuthShell>
  );
}
