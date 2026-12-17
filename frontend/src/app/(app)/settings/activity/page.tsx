"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { AuditEntry } from "@/lib/types";

type Page = { count: number; next: string | null; results: AuditEntry[] };

const FILTERS = [
  { value: "", label: "Everything" },
  { value: "payment.", label: "Payments" },
  { value: "subscription.", label: "Subscription" },
  { value: "member.", label: "Team" },
  { value: "invitation.", label: "Invitations" },
  { value: "org.", label: "Organisation" },
];

const LABELS: Record<string, string> = {
  "payment.started": "Checkout started",
  "payment.succeeded": "Payment succeeded",
  "payment.failed": "Payment failed",
  "payment.refunded": "Payment refunded",
  "payment.late_success": "Payment confirmed later",
  "payment.late_success_flagged": "Payment needs review",
  "subscription.trial_started": "Trial started",
  "subscription.activated": "Subscription activated",
  "subscription.renewed": "Subscription renewed",
  "subscription.past_due": "Renewal failed",
  "subscription.expired": "Subscription ended",
  "subscription.cancelled": "Subscription cancelled",
  "subscription.resumed": "Subscription resumed",
  "subscription.plan_change_scheduled": "Plan change scheduled",
  "subscription.card_updated": "Card updated",
  "member.role_changed": "Role changed",
  "member.removed": "Member removed",
  "member.left": "Member left",
  "invitation.sent": "Invitation sent",
  "invitation.revoked": "Invitation revoked",
  "invitation.accepted": "Invitation accepted",
  "org.updated": "Organisation updated",
  "auth.registered": "Account created",
};

function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function who(label: string) {
  if (label === "reconciler") return "Automatic payment check";
  if (label === "system") return "System";
  if (label.startsWith("webhook:")) return `${label.slice(8)[0].toUpperCase()}${label.slice(9)} (webhook)`;
  return label;
}

export default function ActivityPage() {
  const { org } = useAuth();
  const [filter, setFilter] = useState("");
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (pageNo: number) => {
      if (!org) return;
      setLoading(true);
      setError("");
      try {
        const q = new URLSearchParams({ page: String(pageNo) });
        if (filter) q.set("action", filter);
        const data = await api<Page>(`/orgs/${org.id}/audit-logs/?${q}`);
        setEntries((prev) => (pageNo === 1 ? data.results : [...prev, ...data.results]));
        setHasMore(Boolean(data.next));
        setPage(pageNo);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "Could not load activity.");
      } finally {
        setLoading(false);
      }
    },
    [org, filter],
  );

  useEffect(() => {
    load(1);
  }, [load]);

  if (!org) return null;

  return (
    <>
      <h1 className="text-2xl font-bold">Activity</h1>
      <p className="mt-1 text-sm text-slate-500">A permanent record of billing and team changes in {org.name}.</p>
      {error && <Alert>{error}</Alert>}
      <Card
        title="Recent activity"
        actions={
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
            {FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        }
      >
        {entries.length === 0 && !loading ? (
          <p className="text-sm text-slate-500">Nothing here yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {entries.map((e) => (
              <li key={e.id} className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-baseline sm:gap-4">
                <span className="w-32 shrink-0 text-slate-500">{when(e.created_at)}</span>
                <span className="flex-1">
                  <span className="font-medium">{LABELS[e.action] ?? e.action}</span>
                  {e.message && <span className="text-slate-600"> · {e.message}</span>}
                </span>
                <span className="text-slate-500">{who(e.actor_label)}</span>
              </li>
            ))}
          </ul>
        )}
        {hasMore && (
          <div className="mt-4">
            <Button variant="secondary" loading={loading} onClick={() => load(page + 1)}>
              Load more
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
