"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ActionButton, Badge, Filters, Notice, PageHeader, Pager, Panel, Select, Table, useAction, usePagedList } from "@/components/admin/kit";
import { staff, when, type ReconItem, type ReconRun } from "@/lib/admin";

function RunDetail({ id }: { id: number }) {
  const [items, setItems] = useState<ReconItem[] | null>(null);
  useEffect(() => {
    staff<{ items: ReconItem[] }>(`/reconciliation/runs/${id}/`).then((d) => setItems(d.items)).catch(() => setItems([]));
  }, [id]);
  if (!items) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <Table
      rows={items}
      rowHref={(i) => `/admin/payments/${i.payment_id}`}
      empty="Nothing needed changing in this run."
      columns={[
        { label: "Organisation", render: (i) => i.organization },
        { label: "Reference", render: (i) => <span className="font-mono text-xs">{i.reference}</span> },
        { label: "Outcome", render: (i) => <Badge value={i.outcome} /> },
        { label: "Change", render: (i) => `${i.state_before} → ${i.state_after}` },
        { label: "Note", render: (i) => i.message },
      ]}
    />
  );
}

function Reconciliation() {
  const params = useSearchParams();
  const [withChanges, setWithChanges] = useState("");
  const [open, setOpen] = useState<number | null>(Number(params.get("run")) || null);
  const { data, error, page, setPage, reload } = usePagedList<ReconRun>("/reconciliation/runs/", { with_changes: withChanges });
  const action = useAction();

  return (
    <>
      <PageHeader
        title="Reconciliation"
        subtitle="Every 30 minutes, pending and recently failed payments are checked with Paystack and Flutterwave."
        actions={
          <ActionButton tone="primary" busy={action.busy === "run"} onClick={() =>
            action.run("run", async () => {
              const run = await staff<ReconRun>("/reconciliation/run/", { method: "POST" });
              setOpen(run.id);
              await reload();
            }, "Reconciliation finished.")}>
            Run now
          </ActionButton>
        }
      />
      {error && <Notice>{error}</Notice>}
      {action.error && <Notice>{action.error}</Notice>}
      {action.message && <Notice kind="success">{action.message}</Notice>}
      <Panel actions={<Filters><Select value={withChanges} onChange={setWithChanges} options={[["", "All runs"], ["1", "Runs that changed something"]]} /></Filters>}>
        {data && data.results.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No runs yet.</p>}
        <div className="divide-y divide-slate-100">
          {(data?.results ?? []).map((r) => (
            <div key={r.id} className="py-3">
              <button onClick={() => setOpen(open === r.id ? null : r.id)} className="flex w-full flex-wrap items-center gap-x-5 gap-y-1 text-left text-sm">
                <span className="w-44 font-medium">{when(r.started_at)}</span>
                <span className="text-slate-600">checked {r.checked}</span>
                <span className={r.corrected ? "font-medium text-emerald-700" : "text-slate-500"}>corrected {r.corrected}</span>
                <span className="text-slate-500">pending {r.still_pending}</span>
                <span className={r.flagged ? "font-medium text-amber-700" : "text-slate-500"}>flagged {r.flagged}</span>
                <span className={r.errors ? "font-medium text-red-700" : "text-slate-500"}>errors {r.errors}</span>
                <span className="flex-1 text-right text-xs text-slate-400">{r.triggered_by} {open === r.id ? "▲" : "▼"}</span>
              </button>
              {open === r.id && (
                <div className="mt-3 rounded-lg bg-slate-50 p-3">
                  <RunDetail id={r.id} />
                </div>
              )}
            </div>
          ))}
        </div>
        {data && <Pager page={page} count={data.count} onPage={setPage} />}
      </Panel>
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Reconciliation />
    </Suspense>
  );
}
