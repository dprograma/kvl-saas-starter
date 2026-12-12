"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Alert, AuthShell } from "@/components/ui";
import { api } from "@/lib/api";

function Verify() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<"working" | "ok" | "bad">("working");

  useEffect(() => {
    api("/auth/verify-email/", { method: "POST", json: { token } })
      .then(() => setState("ok"))
      .catch(() => setState("bad"));
  }, [token]);

  return (
    <AuthShell title="Email verification">
      {state === "working" && <p className="text-sm text-slate-600">Checking your link…</p>}
      {state === "ok" && <Alert kind="success">Your email is confirmed. <Link href="/dashboard" className="underline">Continue</Link></Alert>}
      {state === "bad" && <Alert>This link is invalid or has expired. Sign in to request a new one.</Alert>}
    </AuthShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}
