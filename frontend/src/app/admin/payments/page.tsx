"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Badge, Filters, Notice, PageHeader, Pager, Panel, SearchBox, Select, Table, usePagedList } from "@/components/admin/kit";
import { money, when, type AdminPayment } from "@/lib/admin";

function Payments() {
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [state, setState] = useState(params.get("state") ?? "");
  const [purpose, setPurpose] = useState("");
  const [gateway, setGateway] = useState("");
  const [review, setReview] = useState(params.get("needs_review") ?? "");
  const { data, error, page, setPage } = usePagedList<AdminPayment>("/payments/", { search, state, purpose, gateway, needs_review: review });

  return (
    <>
      <PageHeader title="Payments" subtitle="Every checkout, renewal and card check." />
      {error && <Notice>{error}</Notice>}
      <Panel
        actions={
          <Filters>
            <SearchBox value={search} onChange={setSearch} placeholder="Reference, transaction ID, organisation" />
            <Select value={state} onChange={setState} options={[["", "Any state"], ["pending", "Pending"], ["success", "Successful"], ["failed", "Failed"], ["refunded", "Refunded"]]} />
            <Select value={purpose} onChange={setPurpose} options={[["", "Any purpose"], ["checkout", "New subscription"], ["renewal", "Renewal"], ["card_update", "Card update"]]} />
            <Select value={gateway} onChange={setGateway} options={[["", "Any gateway"], ["paystack", "Paystack"], ["flutterwave", "Flutterwave"]]} />
            <Select value={review} onChange={setReview} options={[["", "All"], ["1", "Needs review"]]} />
          </Filters>
        }
      >
        <Table
          rows={data?.results ?? []}
          rowHref={(p) => `/admin/payments/${p.id}`}
          empty={data ? "No payments match." : "Loading…"}
          columns={[
            { label: "Started", render: (p) => when(p.created_at) },
            { label: "Organisation", render: (p) => p.organization.name },
            { label: "Reference", render: (p) => <span className="font-mono text-xs">{p.reference}</span> },
            { label: "Purpose", render: (p) => `${p.plan} · ${p.purpose.replace("_", " ")}` },
            { label: "Amount", render: (p) => money(p.amount, p.currency), className: "text-right whitespace-nowrap" },
            { label: "Gateway", render: (p) => p.gateway },
            {
              label: "State",
              render: (p) => (
                <span className="flex flex-wrap gap-1">
                  <Badge value={p.state} />
                  {p.needs_review && <Badge value="flagged" label="review" />}
                </span>
              ),
            },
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
      <Payments />
    </Suspense>
  );
}
