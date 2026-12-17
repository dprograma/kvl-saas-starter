"use client";

import { useEffect, useState } from "react";
import { ActionButton, Filters, Json, Notice, PageHeader, Pager, Panel, SearchBox, Select, useAction, usePagedList } from "@/components/admin/kit";
import { staff, when, type WebhookRow } from "@/lib/admin";

function Payload({ id }: { id: number }) {
  const [row, setRow] = useState<WebhookRow | null>(null);
  useEffect(() => {
    staff<WebhookRow>(`/webhooks/${id}/`).then(setRow).catch(() => setRow(null));
  }, [id]);
  return row ? <Json value={row.payload} /> : <p className="text-sm text-slate-500">Loading…</p>;
}

export default function WebhooksPage() {
  const [search, setSearch] = useState("");
  const [gateway, setGateway] = useState("");
  const [errors, setErrors] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const { data, error, page, setPage, reload } = usePagedList<WebhookRow>("/webhooks/", { search, gateway, errors });
  const action = useAction();

  return (
    <>
      <PageHeader title="Webhooks" subtitle="Every signed webhook received from Paystack and Flutterwave. Duplicates are stored once." />
      {error && <Notice>{error}</Notice>}
      {action.error && <Notice>{action.error}</Notice>}
      {action.message && <Notice kind="success">{action.message}</Notice>}
      <Panel
        actions={
          <Filters>
            <SearchBox value={search} onChange={setSearch} placeholder="Event ID or type" />
            <Select value={gateway} onChange={setGateway} options={[["", "Any gateway"], ["paystack", "Paystack"], ["flutterwave", "Flutterwave"]]} />
            <Select value={errors} onChange={setErrors} options={[["", "All"], ["1", "With errors"]]} />
          </Filters>
        }
      >
        {data && data.results.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No webhooks yet.</p>}
        <div className="divide-y divide-slate-100">
          {(data?.results ?? []).map((w) => (
            <div key={w.id} className="py-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <button onClick={() => setOpen(open === w.id ? null : w.id)} className="flex flex-1 flex-wrap items-center gap-x-4 text-left">
                  <span className="w-44 text-slate-500">{when(w.received_at)}</span>
                  <span className="w-24">{w.gateway}</span>
                  <span className="w-40 font-mono text-xs">{w.event_type}</span>
                  <span className="font-mono text-xs text-slate-500">{w.reference || "—"}</span>
                  {w.error && <span className="text-xs text-red-700">{w.error}</span>}
                </button>
                {w.reference && (
                  <ActionButton busy={action.busy === `replay-${w.id}`} disabled={action.busy !== null}
                    onClick={() => action.run(`replay-${w.id}`, async () => {
                      await staff(`/webhooks/${w.id}/replay/`, { method: "POST" });
                      await reload();
                    }, "Replayed: the payment was re-checked with the gateway.")}>
                    Replay
                  </ActionButton>
                )}
              </div>
              {open === w.id && (
                <div className="mt-3">
                  <Payload id={w.id} />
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
