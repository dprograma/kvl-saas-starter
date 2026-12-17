"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ActionButton, ActivityList, Badge, Json, KeyValues, Notice, PageHeader, Panel, Table, useAction } from "@/components/admin/kit";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { money, staff, when, type AdminPaymentDetail } from "@/lib/admin";

export default function PaymentPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [p, setP] = useState<AdminPaymentDetail | null>(null);
  const [error, setError] = useState("");
  const [showRaw, setShowRaw] = useState(false);
  const { busy, error: actionError, message, run } = useAction();

  const load = useCallback(async () => {
    try {
      setP(await staff<AdminPaymentDetail>(`/payments/${id}/`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load.");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <Notice>{error}</Notice>;
  if (!p) return <p className="text-sm text-slate-500">Loading…</p>;

  const act = (action: string, body: Record<string, string>, success: string) =>
    run(action, async () => {
      await staff(`/payments/${p.id}/${action}/`, { method: "POST", json: body });
      await load();
    }, success);
  const disabled = busy !== null;

  return (
    <>
      <PageHeader
        title={`${money(p.amount, p.currency)} · ${p.organization.name}`}
        subtitle={<Link href="/admin/payments" className="text-emerald-700">← All payments</Link>}
        actions={
          <>
            {p.state === "pending" && (
              <ActionButton busy={busy === "reverify"} disabled={disabled} onClick={() => act("reverify", {}, "Checked with the gateway.")}>
                Check with gateway now
              </ActionButton>
            )}
            {p.needs_review && (
              <ActionButton busy={busy === "resolve-review"} disabled={disabled}
                onClick={() => {
                  const note = prompt("What did you do about it? (saved to the audit log)");
                  if (note) act("resolve-review", { note }, "Marked as resolved.");
                }}>
                Mark review resolved
              </ActionButton>
            )}
            {p.state === "success" && user?.is_superuser && (
              <ActionButton tone="danger" busy={busy === "refund"} disabled={disabled}
                onClick={() => {
                  const note = prompt(`Refund ${money(p.amount, p.currency)} in full to the customer's card? This can't be undone. Reason:`);
                  if (note) act("refund", { note }, "Refund sent to the gateway.");
                }}>
                Refund in full
              </ActionButton>
            )}
          </>
        }
      />
      {actionError && <Notice>{actionError}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      {p.needs_review && <Notice>Needs review: {p.review_note}</Notice>}

      <Panel title="Payment">
        <KeyValues
          items={[
            ["State", <Badge key="s" value={p.state} />],
            ["Purpose", `${p.plan} · ${p.purpose.replace("_", " ")}`],
            ["Organisation", <Link key="o" href={`/admin/organizations/${p.organization.id}`} className="text-emerald-700">{p.organization.name}</Link>],
            ["Reference", <span key="r" className="font-mono text-xs">{p.reference}</span>],
            ["Gateway", p.gateway],
            ["Gateway transaction", p.gateway_transaction_id || "—"],
            ["Started", when(p.created_at)],
            ["Paid", when(p.paid_at)],
            ["Last checked", when(p.last_checked_at)],
            ["Failure reason", p.failure_reason || "—"],
            ["Reconciler re-checks", p.reconcile_checks],
            ["Note", p.review_note || "—"],
          ]}
        />
      </Panel>

      <Panel title="Reconciliation history">
        <Table
          rows={p.reconciliation}
          empty="The reconciler hasn't had to change this payment."
          columns={[
            { label: "When", render: (r) => when(r.created_at) },
            { label: "Outcome", render: (r) => <Badge value={r.outcome} /> },
            { label: "Change", render: (r) => `${r.state_before} → ${r.state_after}` },
            { label: "Gateway said", render: (r) => r.gateway_status || "—" },
            { label: "Note", render: (r) => r.message },
          ]}
        />
      </Panel>

      <Panel title="Audit trail">
        <ActivityList rows={p.activity} />
      </Panel>

      <Panel title="Gateway response" actions={<ActionButton onClick={() => setShowRaw((v) => !v)}>{showRaw ? "Hide" : "Show"}</ActionButton>}>
        {showRaw ? <Json value={p.raw} /> : <p className="text-sm text-slate-500">The last raw response from {p.gateway}.</p>}
      </Panel>
    </>
  );
}
