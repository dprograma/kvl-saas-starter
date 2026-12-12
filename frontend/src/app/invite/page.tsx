"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Alert, AuthShell, Button } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type InviteInfo = { email: string; role: string; organization_name: string };

function Invite() {
  const token = useSearchParams().get("token") ?? "";
  const { user, loading, reload, setOrgId } = useAuth();
  const router = useRouter();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<InviteInfo>(`/orgs/invitations/${token}/`)
      .then(setInfo)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Invitation not found."));
  }, [token]);

  async function accept() {
    setBusy(true);
    try {
      const res = await api<{ organization_id: string }>(`/orgs/invitations/${token}/accept/`, { method: "POST" });
      setOrgId(res.organization_id);
      await reload();
      router.replace("/dashboard");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not accept the invitation.");
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Team invitation">
      {error && <Alert>{error}</Alert>}
      {info && !error && (
        <div className="space-y-4 text-sm">
          <p>
            You&apos;ve been invited to join <strong>{info.organization_name}</strong> as {info.role}.
          </p>
          {loading ? null : user ? (
            <Button className="w-full" loading={busy} onClick={accept}>Accept invitation</Button>
          ) : (
            <div className="space-y-2">
              <Link href={`/register?invite=${token}&email=${encodeURIComponent(info.email)}`} className="block rounded-lg bg-emerald-600 px-4 py-2 text-center font-medium text-white">
                Create an account
              </Link>
              <Link href={`/login?next=${encodeURIComponent(`/invite?token=${token}`)}`} className="block text-center text-emerald-700">
                I already have an account
              </Link>
            </div>
          )}
        </div>
      )}
    </AuthShell>
  );
}

export default function InvitePage() {
  return (
    <Suspense>
      <Invite />
    </Suspense>
  );
}
