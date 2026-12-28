"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Badge, Button, PageHeader } from "@/components/ui";
import { api, formatDate, formatMoney } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Member, Subscription } from "@/lib/types";

const STATUS: Record<Subscription["status"], [string, "green" | "amber" | "red" | "gray" | "blue"]> = {
  trialing: ["Free trial", "blue"],
  active: ["Active", "green"],
  past_due: ["Payment due", "amber"],
  cancelled: ["Cancelled", "gray"],
  expired: ["Expired", "red"],
};

export default function Dashboard() {
  const { user, org } = useAuth();
  const [sub, setSub] = useState<Subscription | null | undefined>(undefined);
  const [members, setMembers] = useState<number | null>(null);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (!org) return;
    api<{ subscription: Subscription | null }>(`/billing/${org.id}/subscription/`).then((r) => setSub(r.subscription));
    api<Member[]>(`/orgs/${org.id}/members/`).then((m) => setMembers(m.length)).catch(() => setMembers(null));
  }, [org]);

  const daysLeft = sub ? Math.max(0, Math.ceil((new Date(sub.current_period_end).getTime() - Date.now()) / 86_400_000)) : null;

  return (
    <>
      <PageHeader
        title={`Welcome${user?.full_name ? `, ${user.full_name.split(" ")[0]}` : ""}`}
        subtitle={org ? `Here's what's happening at ${org.name}.` : undefined}
      />
      {user && !user.email_verified && (
        <Alert kind="info">
          Please confirm your email address.{" "}
          {resent ? "Link sent." : (
            <button className="font-medium underline" onClick={() => api("/auth/verify-email/resend/", { method: "POST" }).then(() => setResent(true))}>
              Resend link
            </button>
          )}
        </Alert>
      )}
      {sub && <PlanBanner sub={sub} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Plan" value={sub ? sub.plan.name : sub === null ? "None" : "…"}>
          {sub && `${formatMoney(sub.price.amount, sub.price.currency)} / ${sub.price.interval === "month" ? "month" : "year"}`}
        </Stat>
        <Stat label={sub?.status === "trialing" ? "Trial ends" : "Renews on"} value={sub ? formatDate(sub.current_period_end) : "…"}>
          {sub && (
            <span className="inline-flex items-center gap-2">
              <Badge tone={STATUS[sub.status][1]}>{STATUS[sub.status][0]}</Badge>
              {daysLeft !== null && sub.status !== "expired" && <span>{daysLeft} days left</span>}
            </span>
          )}
        </Stat>
        <Stat label="Team" value={members === null ? "…" : `${members} ${members === 1 ? "member" : "members"}`}>
          <Link href="/settings/team" className="font-medium text-emerald-700 hover:text-emerald-800">Invite people →</Link>
        </Stat>
      </div>

      <section className="relative overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-white/70 p-10 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-lg shadow-emerald-700/20">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5" />
          </svg>
        </div>
        <h2 className="mt-5 text-lg font-semibold text-slate-900">Your product goes here</h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-slate-500">
          This is where your app&apos;s main screen lives. Use <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">HasActiveSubscription</code> or{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">requires_feature(&quot;reports&quot;)</code> on your API views to gate paid features by plan.
        </p>
      </section>
    </>
  );
}

function Stat({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm shadow-slate-200/60">
      <p className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-2 text-xl font-semibold tracking-tight text-slate-900">{value}</p>
      {children && <div className="mt-2 text-sm text-slate-500">{children}</div>}
    </div>
  );
}

function PlanBanner({ sub }: { sub: Subscription }) {
  if (sub.status === "trialing")
    return (
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-5 text-white shadow-lg shadow-emerald-900/10">
        <div>
          <p className="font-semibold">You&apos;re on a free trial of {sub.plan.name}</p>
          <p className="text-sm text-emerald-50">Your trial ends on {formatDate(sub.current_period_end)}. Choose a plan to keep everything running.</p>
        </div>
        <Link href="/settings/billing" className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-emerald-700 shadow hover:bg-emerald-50">
          Choose a plan
        </Link>
      </div>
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
