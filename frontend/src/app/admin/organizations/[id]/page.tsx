"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ActionButton, ActivityList, Badge, KeyValues, Notice, PageHeader, Panel, Table, useAction } from "@/components/admin/kit";
import { SubscriptionActions } from "@/components/admin/SubscriptionActions";
import { ApiError } from "@/lib/api";
import { money, staff, when, type AdminMembership, type AdminOrg, type AdminPayment, type AdminSubscription, type AuditRow } from "@/lib/admin";

type Detail = { organization: AdminOrg; subscription: AdminSubscription | null; members: AdminMembership[]; payments: AdminPayment[]; activity: AuditRow[] };

export default function OrganizationPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: "", billing_email: "" });
  const action = useAction();

  const load = useCallback(async () => {
    try {
      const d = await staff<Detail>(`/organizations/${id}/`);
      setData(d);
      setForm({ name: d.organization.name, billing_email: d.organization.billing_email });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load.");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  const { organization: org, subscription: sub } = data;

  return (
    <>
      <PageHeader
        title={org.name}
        subtitle={<Link href="/admin/organizations" className="text-emerald-700">← All organisations</Link>}
        actions={<ActionButton onClick={() => setEditing((v) => !v)}>{editing ? "Close" : "Edit details"}</ActionButton>}
      />
      {action.error && <Notice>{action.error}</Notice>}
      {action.message && <Notice kind="success">{action.message}</Notice>}

      {editing && (
        <Panel title="Edit details">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              action.run("save", async () => {
                await staff(`/organizations/${id}/`, { method: "PATCH", json: form });
                setEditing(false);
                await load();
              }, "Saved.");
            }}
          >
            <label className="text-sm">
              <span className="block text-xs text-slate-500">Name</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5" />
            </label>
            <label className="text-sm">
              <span className="block text-xs text-slate-500">Billing email</span>
              <input type="email" value={form.billing_email} onChange={(e) => setForm({ ...form, billing_email: e.target.value })} className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5" />
            </label>
            <button disabled={action.busy !== null} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
              {action.busy ? "Saving…" : "Save"}
            </button>
          </form>
        </Panel>
      )}

      <Panel title="Details">
        <KeyValues items={[["ID", <span key="id" className="font-mono text-xs">{org.id}</span>], ["Slug", org.slug], ["Billing email", org.billing_email || "—"], ["Members", org.members], ["Created", when(org.created_at)]]} />
      </Panel>

      <Panel title="Subscription">
        {sub ? (
          <div className="space-y-4">
            <KeyValues
              items={[
                ["Status", <Badge key="s" value={sub.status} />],
                ["Plan", sub.price.label],
                ["Next plan", sub.pending_price ?? "—"],
                [sub.status === "trialing" ? "Trial ends" : "Period ends", when(sub.current_period_end)],
                ["Cancels at period end", sub.cancel_at_period_end ? "Yes" : "No"],
                ["Card", sub.has_payment_method ? `${sub.card_brand} •••• ${sub.card_last4} (${sub.card_exp})` : "None saved"],
                ["Gateway", sub.gateway || "—"],
                ["Failed attempts", sub.retry_count],
                ["Next retry", when(sub.next_retry_at)],
              ]}
            />
            <SubscriptionActions sub={sub} onDone={load} />
          </div>
        ) : (
          <p className="text-sm text-slate-500">No subscription.</p>
        )}
      </Panel>

      <Panel title="Members">
        <Table
          rows={data.members}
          rowHref={(m) => `/admin/users/${m.user_id}`}
          columns={[
            { label: "Email", render: (m) => m.email },
            { label: "Name", render: (m) => m.full_name || "—" },
            { label: "Role", render: (m) => m.role },
            { label: "Joined", render: (m) => when(m.created_at) },
          ]}
        />
      </Panel>

      <Panel title="Payments">
        <Table
          rows={data.payments}
          rowHref={(p) => `/admin/payments/${p.id}`}
          empty="No payments yet."
          columns={[
            { label: "Started", render: (p) => when(p.created_at) },
            { label: "Reference", render: (p) => <span className="font-mono text-xs">{p.reference}</span> },
            { label: "Purpose", render: (p) => p.purpose.replace("_", " ") },
            { label: "Amount", render: (p) => money(p.amount, p.currency), className: "text-right" },
            { label: "State", render: (p) => <Badge value={p.state} /> },
          ]}
        />
      </Panel>

      <Panel title="Activity">
        <ActivityList rows={data.activity} />
      </Panel>
    </>
  );
}
