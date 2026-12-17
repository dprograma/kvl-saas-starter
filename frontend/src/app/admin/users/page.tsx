"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Badge, Filters, Notice, PageHeader, Pager, Panel, SearchBox, Select, Table, usePagedList } from "@/components/admin/kit";
import { when, type AdminUser } from "@/lib/admin";

function Users() {
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [role, setRole] = useState(params.get("role") ?? "");
  const { data, error, page, setPage } = usePagedList<AdminUser>("/users/", { search, role });

  return (
    <>
      <PageHeader title="Users" subtitle="Everyone with an account." />
      {error && <Notice>{error}</Notice>}
      <Panel
        actions={
          <Filters>
            <SearchBox value={search} onChange={setSearch} placeholder="Email, name or phone" />
            <Select value={role} onChange={setRole} options={[["", "Everyone"], ["staff", "Staff"], ["unverified", "Email not verified"], ["inactive", "Deactivated"]]} />
          </Filters>
        }
      >
        <Table
          rows={data?.results ?? []}
          rowHref={(u) => `/admin/users/${u.id}`}
          empty={data ? "No users match." : "Loading…"}
          columns={[
            { label: "Email", render: (u) => <span className="font-medium">{u.email}</span> },
            { label: "Name", render: (u) => u.full_name || "—" },
            { label: "Orgs", render: (u) => u.organizations, className: "text-right" },
            {
              label: "Status",
              render: (u) => (
                <span className="flex flex-wrap gap-1">
                  {!u.is_active && <Badge value="expired" label="deactivated" />}
                  {u.is_superuser ? <Badge value="refunded" label="superuser" /> : u.is_staff && <Badge value="trialing" label="staff" />}
                  {!u.email_verified && <Badge value="pending" label="unverified" />}
                  {u.is_active && u.email_verified && !u.is_staff && <Badge value="active" label="active" />}
                </span>
              ),
            },
            { label: "Last sign-in", render: (u) => when(u.last_login) },
            { label: "Joined", render: (u) => when(u.date_joined) },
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
      <Users />
    </Suspense>
  );
}
