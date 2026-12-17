"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Filters, Notice, PageHeader, Pager, Panel, SearchBox, Select, usePagedList } from "@/components/admin/kit";
import { when, type AuditRow } from "@/lib/admin";

function changesText(changes: AuditRow["changes"]) {
  return Object.entries(changes)
    .map(([k, [a, b]]) => `${k}: ${String(a ?? "—")} → ${String(b ?? "—")}`)
    .join(" · ");
}

function Audit() {
  const params = useSearchParams();
  const [action, setAction] = useState(params.get("action") ?? "");
  const [actor, setActor] = useState("");
  const [search, setSearch] = useState("");
  const { data, error, page, setPage } = usePagedList<AuditRow>("/audit-logs/", { action, actor, search, organization: params.get("organization") ?? "" });

  return (
    <>
      <PageHeader title="Audit log" subtitle="Append-only record of every change: customers, staff, webhooks and the reconciler." />
      {error && <Notice>{error}</Notice>}
      <Panel
        actions={
          <Filters>
            <Select
              value={action}
              onChange={setAction}
              options={[["", "Everything"], ["staff.", "Staff actions"], ["payment.", "Payments"], ["subscription.", "Subscriptions"], ["auth.", "Sign-ins and accounts"], ["auth.login_failed", "Failed sign-ins"], ["member.", "Team"], ["invitation.", "Invitations"], ["org.", "Organisations"]]}
            />
            <SearchBox value={actor} onChange={setActor} placeholder="Who (email, webhook, reconciler)" />
            <SearchBox value={search} onChange={setSearch} placeholder="Message, organisation or ID" />
          </Filters>
        }
      >
        {data && data.results.length === 0 && <p className="py-6 text-center text-sm text-slate-500">Nothing matches.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {(data?.results ?? []).map((r) => (
            <li key={r.id} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr_14rem]">
              <span className="text-slate-500">{when(r.created_at)}</span>
              <span>
                <span className="font-mono text-xs text-slate-800">{r.action}</span>
                {r.organization && (
                  <a href={`/admin/organizations/${r.organization.id}`} className="ml-2 text-emerald-700">
                    {r.organization.name}
                  </a>
                )}
                {r.message && <span className="block text-slate-600">{r.message}</span>}
                {Object.keys(r.changes).length > 0 && <span className="block text-xs text-slate-500">{changesText(r.changes)}</span>}
              </span>
              <span className="text-slate-500 sm:text-right">
                {r.actor_label}
                {r.ip_address && <span className="block text-xs text-slate-400">{r.ip_address}</span>}
              </span>
            </li>
          ))}
        </ul>
        {data && <Pager page={page} count={data.count} onPage={setPage} />}
      </Panel>
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Audit />
    </Suspense>
  );
}
