"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Button, Card } from "@/components/ui";
import { api, formatDate } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Subscription } from "@/lib/types";

export default function Dashboard() {
  const { user, org } = useAuth();
  const [sub, setSub] = useState<Subscription | null | undefined>(undefined);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (org) api<{ subscription: Subscription | null }>(`/billing/${org.id}/subscription/`).then((r) => setSub(r.subscription));
  }, [org]);

  return (
    <>
      <h1 className="text-2xl font-bold">Welcome{user?.full_name ? `, ${user.full_name.split(" ")[0]}` : ""}</h1>
      {user && !user.email_verified && (
        <Alert kind="info">
          Please confirm your email address.{" "}
          {resent ? "Link sent." : (
            <button className="underline" onClick={() => api("/auth/verify-email/resend/", { method: "POST" }).then(() => setResent(true))}>
              Resend link
            </button>
          )}
        </Alert>
      )}
      {sub && <PlanBanner sub={sub} />}
      <Card title="Your product goes here">
        <p className="text-sm text-slate-600">
          This is where your app&apos;s main screen lives. Use <code>HasActiveSubscription</code> or{" "}
          <code>requires_feature(&quot;reports&quot;)</code> on your API views to gate paid features by plan.
        </p>
      </Card>
    </>
  );
}

function PlanBanner({ sub }: { sub: Subscription }) {
  if (sub.status === "trialing")
    return (
      <Alert kind="info">
        You&apos;re on a free trial of {sub.plan.name} until {formatDate(sub.current_period_end)}.{" "}
        <Link href="/settings/billing" className="font-medium underline">Choose a plan</Link>
      </Alert>
    );
  if (sub.status === "past_due")
    return (
      <Alert>
        Your last payment failed. We&apos;ll retry on {formatDate(sub.next_retry_at)}.{" "}
        <Link href="/settings/billing" className="font-medium underline">Update payment</Link>
      </Alert>
    );
  if (!sub.is_usable)
    return (
      <Alert>
        Your subscription has ended. <Link href="/settings/billing"><Button className="ml-2">Reactivate</Button></Link>
      </Alert>
    );
  return null;
}
