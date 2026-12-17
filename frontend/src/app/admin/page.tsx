"use client";

import { useEffect, useState } from "react";
import { Badge, Notice, PageHeader, Panel, Stat, Table } from "@/components/admin/kit";
import { ApiError } from "@/lib/api";
import { money, staff, when, type Overview } from "@/lib/admin";

function moneyList(values: Record<string, number>) {
  const entries = Object.entries(values);
  if (entries.length === 0) return "—";
  return entries.map(([cur, v]) => money(v, cur)).join(" · ");
}

export default function OverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    staff<Overview>("/overview/").then(setData).catch((e) => setError(e instanceof ApiError ? e.message : "Could not load."));
  }, []);

  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  const subs = data.subscriptions;
  const run = data.last_reconciliation;

  return (
    <>
      <PageHeader title="Overview" subtitle="How the business is doing right now." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Monthly recurring revenue" value={moneyList(data.mrr)} hint="Active and past-due subscriptions" />
        <Stat label="Revenue, last 30 days" value={moneyList(data.revenue_30d)} hint="Successful payments, refunds excluded" />
        <Stat label="Paying customers" value={subs.active ?? 0} hint={`${subs.past_due ?? 0} past due`} href="/admin/subscriptions?status=active" />
        <Stat label="Trials" value={subs.trialing ?? 0} hint={`${data.trials_ending_7d} ending in 7 days`} href="/admin/subscriptions?status=trialing" />
        <Stat label="Organisations" value={data.organizations} hint={`${data.new_organizations_30d} new in 30 days`} href="/admin/organizations" />
        <Stat label="Users" value={data.users} href="/admin/users" />
        <Stat
          label="Payments to review"
          value={data.payments.needs_review}
          hint="Duplicates whose refund failed, or amount mismatches"
          href="/admin/payments?needs_review=1"
          tone={data.payments.needs_review ? "warn" : undefined}
        />
        <Stat
          label="Stuck or failing"
          value={data.payments.pending_over_30m}
          hint={`pending over 30 min · ${data.payments.failed_7d} failed in 7 days`}
          href="/admin/payments?state=pending"
          tone={data.payments.pending_over_30m ? "warn" : undefined}
        />
      </div>

      <Panel title="Last reconciliation">
        {run ? (
          <p className="text-sm text-slate-700">
            {when(run.started_at)} · checked {run.checked}, corrected {run.corrected}, still pending {run.still_pending}, flagged {run.flagged},
            errors {run.errors} ·{" "}
            <a href={`/admin/reconciliation?run=${run.id}`} className="text-emerald-700">
              details
            </a>
          </p>
        ) : (
          <p className="text-sm text-slate-500">No reconciliation has run yet. It runs every 30 minutes once Celery beat is up.</p>
        )}
      </Panel>

      <Panel title="Recent payments">
        <Table
          rows={data.recent_payments}
          rowHref={(p) => `/admin/payments/${p.id}`}
          columns={[
            { label: "When", render: (p) => when(p.paid_at ?? p.created_at) },
            { label: "Organisation", render: (p) => p.organization.name },
            { label: "Plan", render: (p) => `${p.plan} · ${p.purpose.replace("_", " ")}` },
            { label: "Amount", render: (p) => money(p.amount, p.currency), className: "text-right" },
            { label: "State", render: (p) => <Badge value={p.state} /> },
          ]}
        />
      </Panel>
    </>
  );
}
