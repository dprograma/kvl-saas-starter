"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, inputClass, PageHeader } from "@/components/ui";
import { api, ApiError, formatDate } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Invitation, Member, Role } from "@/lib/types";

export default function TeamPage() {
  const { org, user } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const isAdmin = org?.role === "owner" || org?.role === "admin";

  const load = useCallback(async () => {
    if (!org) return;
    setMembers(await api<Member[]>(`/orgs/${org.id}/members/`));
    if (isAdmin) setInvites(await api<Invitation[]>(`/orgs/${org.id}/invitations/`));
  }, [org, isAdmin]);

  useEffect(() => {
    load().catch(() => setError("Could not load your team."));
  }, [load]);

  async function act(fn: () => Promise<unknown>, success?: string) {
    setError("");
    setNotice("");
    try {
      await fn();
      if (success) setNotice(success);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? Object.values(e.body.fields ?? {}).flat()[0] ?? e.message : "Something went wrong.");
    }
  }

  async function invite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setBusy(true);
    await act(() => api(`/orgs/${org!.id}/invitations/`, { method: "POST", json: data }), `Invitation sent to ${data.email}.`);
    form.reset();
    setBusy(false);
  }

  if (!org) return null;

  return (
    <>
      <PageHeader title="Team" subtitle={`People who can access ${org.name}.`} />
      {error && <Alert>{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      {isAdmin && (
        <Card title="Invite someone">
          <form onSubmit={invite} className="flex flex-wrap items-end gap-3">
            <input name="email" type="email" required placeholder="name@company.com" className={`min-w-60 flex-1 ${inputClass}`} />
            <select name="role" className="rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-sm shadow-sm">
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
            <Button loading={busy}>Send invite</Button>
          </form>
        </Card>
      )}

      <Card title={`Members (${members.length})`}>
        <ul className="divide-y divide-stone-100">
          {members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div className="flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-brand-100 font-display text-sm font-semibold text-brand-800">
                  {(m.full_name || m.email).split(/[\s@]+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("")}
                </span>
                <div>
                <div className="font-medium">{m.full_name || m.email}{m.user_id === user?.id && " (you)"}</div>
                <div className="text-stone-500">{m.email}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {isAdmin && m.user_id !== user?.id ? (
                  <>
                    <select
                      value={m.role}
                      onChange={(e) => act(() => api(`/orgs/${org.id}/members/${m.id}/`, { method: "PATCH", json: { role: e.target.value as Role } }))}
                      className="rounded-md border border-stone-300 px-2 py-1"
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                      {org.role === "owner" && <option value="owner">Owner</option>}
                    </select>
                    <Button
                      variant="danger"
                      onClick={() => confirm(`Remove ${m.email}?`) && act(() => api(`/orgs/${org.id}/members/${m.id}/`, { method: "DELETE" }))}
                    >
                      Remove
                    </Button>
                  </>
                ) : (
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs capitalize">{m.role}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {isAdmin && invites.length > 0 && (
        <Card title="Pending invitations">
          <ul className="divide-y divide-stone-100">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center justify-between py-3 text-sm">
                <span>{i.email} · <span className="capitalize">{i.role}</span> · expires {formatDate(i.expires_at)}</span>
                <Button variant="secondary" onClick={() => act(() => api(`/orgs/${org.id}/invitations/${i.id}/`, { method: "DELETE" }))}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
