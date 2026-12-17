"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ActionButton, ActivityList, KeyValues, Notice, PageHeader, Panel, Table, useAction } from "@/components/admin/kit";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { staff, when, type AdminMembership, type AdminUser, type AuditRow } from "@/lib/admin";

type Detail = { user: AdminUser; memberships: AdminMembership[]; activity: AuditRow[] };

export default function UserPage() {
  const { id } = useParams<{ id: string }>();
  const { user: me } = useAuth();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const { busy, error: actionError, message, run } = useAction();

  const load = useCallback(async () => {
    try {
      setData(await staff<Detail>(`/users/${id}/`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load.");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  const u = data.user;
  const isMe = me?.id === u.id;

  const patch = (key: string, body: Record<string, boolean>, success: string) =>
    run(key, async () => {
      await staff(`/users/${u.id}/`, { method: "PATCH", json: body });
      await load();
    }, success);
  const post = (action: string, success: string) =>
    run(action, () => staff(`/users/${u.id}/${action}/`, { method: "POST" }), success);
  const disabled = busy !== null;

  return (
    <>
      <PageHeader title={u.email} subtitle={<Link href="/admin/users" className="text-emerald-700">← All users</Link>} />
      {actionError && <Notice>{actionError}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      <Panel title="Account">
        <KeyValues
          items={[
            ["Name", u.full_name || "—"],
            ["Phone", u.phone || "—"],
            ["Email verified", u.email_verified ? "Yes" : "No"],
            ["Active", u.is_active ? "Yes" : "No (cannot sign in)"],
            ["Access", u.is_superuser ? "Superuser" : u.is_staff ? "Staff" : "Customer"],
            ["Joined", when(u.date_joined)],
            ["Last sign-in", when(u.last_login)],
          ]}
        />
        <div className="mt-5 flex flex-wrap gap-2">
          <ActionButton busy={busy === "send-password-reset"} disabled={disabled} onClick={() => post("send-password-reset", "Password reset email sent.")}>
            Send password reset
          </ActionButton>
          {!u.email_verified && (
            <>
              <ActionButton busy={busy === "resend-verification"} disabled={disabled} onClick={() => post("resend-verification", "Verification email sent.")}>
                Resend verification
              </ActionButton>
              <ActionButton busy={busy === "verify"} disabled={disabled} onClick={() => patch("verify", { email_verified: true }, "Marked as verified.")}>
                Mark email verified
              </ActionButton>
            </>
          )}
          {!isMe &&
            (u.is_active ? (
              <ActionButton tone="danger" busy={busy === "active"} disabled={disabled}
                onClick={() => confirm(`Deactivate ${u.email}? They will be signed out and can't sign in.`) && patch("active", { is_active: false }, "Deactivated.")}>
                Deactivate
              </ActionButton>
            ) : (
              <ActionButton busy={busy === "active"} disabled={disabled} onClick={() => patch("active", { is_active: true }, "Reactivated.")}>
                Reactivate
              </ActionButton>
            ))}
          {me?.is_superuser && !isMe && (
            <ActionButton busy={busy === "staff"} disabled={disabled}
              onClick={() => confirm(u.is_staff ? "Remove staff access?" : "Give this person access to the staff console?") && patch("staff", { is_staff: !u.is_staff }, "Access updated.")}>
              {u.is_staff ? "Remove staff access" : "Make staff"}
            </ActionButton>
          )}
        </div>
      </Panel>
      <Panel title="Organisations">
        <Table
          rows={data.memberships}
          rowHref={(m) => `/admin/organizations/${m.organization_id}`}
          empty="Not a member of any organisation."
          columns={[
            { label: "Organisation", render: (m) => m.organization_name },
            { label: "Role", render: (m) => m.role },
            { label: "Since", render: (m) => when(m.created_at) },
          ]}
        />
      </Panel>
      <Panel title="Activity">
        <ActivityList rows={data.activity} />
      </Panel>
    </>
  );
}
