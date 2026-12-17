"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Badge, Filters, Notice, PageHeader, Pager, Panel, SearchBox, Select, usePagedList } from "@/components/admin/kit";
import { SubscriptionActions } from "@/components/admin/SubscriptionActions";
import { when, type AdminSubscription } from "@/lib/admin";

function Subscriptions() {
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [cancelling, setCancelling] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const { data, error, page, setPage, reload } = usePagedList<AdminSubscription>("/subscriptions/", { search, status, cancelling });

  return (
    <>
      <PageHeader title="Subscriptions" subtitle="Sorted by the next renewal or trial end." />
      {error && <Notice>{error}</Notice>}
      <Panel
        actions={
          <Filters>
            <SearchBox value={search} onChange={setSearch} placeholder="Organisation or billing email" />
            <Select value={status} onChange={setStatus} options={[["", "Any status"], ["trialing", "Trialing"], ["active", "Active"], ["past_due", "Past due"], ["cancelled", "Cancelled"], ["expired", "Expired"]]} />
            <Select value={cancelling} onChange={setCancelling} options={[["", "All"], ["1", "Cancelling at period end"]]} />
          </Filters>
        }
      >
        {data && data.results.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No subscriptions match.</p>}
        <div className="divide-y divide-slate-100">
          {(data?.results ?? []).map((s) => (
            <div key={s.id} className="py-3">
              <button onClick={() => setOpen(open === s.id ? null : s.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-left text-sm">
                <span className="min-w-48 flex-1 font-medium">{s.organization.name}</span>
                <span className="w-56 text-slate-600">{s.price.label}</span>
                <Badge value={s.status} />
                {s.cancel_at_period_end && <Badge value="cancelled" label="cancelling" />}
                <span className="w-44 text-slate-500">{s.status === "trialing" ? "Trial ends" : "Renews"} {when(s.current_period_end)}</span>
                <span className="text-slate-400">{open === s.id ? "▲" : "▼"}</span>
              </button>
              {open === s.id && (
                <div className="mt-3 rounded-lg bg-slate-50 p-4">
                  <p className="mb-3 text-xs text-slate-500">
                    Card: {s.has_payment_method ? `${s.card_brand} •••• ${s.card_last4}` : "none"} · failed attempts {s.retry_count}
                    {s.next_retry_at && ` · next retry ${when(s.next_retry_at)}`}
                    {s.pending_price && ` · moving to ${s.pending_price}`} ·{" "}
                    <a href={`/admin/organizations/${s.organization.id}`} className="text-emerald-700">open organisation</a>
                  </p>
                  <SubscriptionActions sub={s} onDone={reload} />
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
      <Subscriptions />
    </Suspense>
  );
}
