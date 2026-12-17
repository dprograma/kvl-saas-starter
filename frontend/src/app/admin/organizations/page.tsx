"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Badge, Filters, Notice, PageHeader, Pager, Panel, SearchBox, Select, Table, usePagedList } from "@/components/admin/kit";
import { when, type AdminOrg } from "@/lib/admin";

function Orgs() {
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [status, setStatus] = useState(params.get("status") ?? "");
  const { data, error, page, setPage } = usePagedList<AdminOrg>("/organizations/", { search, status });

  return (
    <>
      <PageHeader title="Organisations" subtitle="Every customer workspace." />
      {error && <Notice>{error}</Notice>}
      <Panel
        actions={
          <Filters>
            <SearchBox value={search} onChange={setSearch} placeholder="Name, slug or member email" />
            <Select
              value={status}
              onChange={setStatus}
              options={[["", "Any status"], ["trialing", "Trialing"], ["active", "Active"], ["past_due", "Past due"], ["cancelled", "Cancelled"], ["expired", "Expired"], ["none", "No subscription"]]}
            />
          </Filters>
        }
      >
        <Table
          rows={data?.results ?? []}
          rowHref={(o) => `/admin/organizations/${o.id}`}
          empty={data ? "No organisations match." : "Loading…"}
          columns={[
            { label: "Name", render: (o) => <span className="font-medium">{o.name}</span> },
            { label: "Billing email", render: (o) => o.billing_email || "—" },
            { label: "Members", render: (o) => o.members, className: "text-right" },
            { label: "Plan", render: (o) => o.plan ?? "—" },
            { label: "Status", render: (o) => <Badge value={o.status} /> },
            { label: "Created", render: (o) => when(o.created_at) },
          ]}
        />
        {data && <Pager page={page} count={data.count} onPage={setPage} />}
      </Panel>
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Orgs />
    </Suspense>
  );
}
