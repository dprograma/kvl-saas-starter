"use client";

import { useState } from "react";
import { Alert, Button, Card, Field, PageHeader } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function ProfilePage() {
  const { user, org, reload } = useAuth();
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  async function save(path: string, method: string, data: Record<string, FormDataEntryValue>, ok: string) {
    setMsg(null);
    try {
      await api(path, { method, json: data });
      await reload();
      setMsg({ kind: "success", text: ok });
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof ApiError ? Object.values(e.body.fields ?? {}).flat()[0] ?? e.message : "Something went wrong." });
    }
  }

  const submit = (path: string, method: string, ok: string) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    save(path, method, Object.fromEntries(new FormData(e.currentTarget)), ok);
  };

  if (!user || !org) return null;

  return (
    <>
      <PageHeader title="Profile" subtitle="Your account and organisation details." />
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <Card title="Your details">
        <form onSubmit={submit("/auth/me/", "PATCH", "Profile saved.")} className="grid gap-4 sm:max-w-md">
          <Field label="Full name" name="full_name" defaultValue={user.full_name} />
          <Field label="Phone" name="phone" defaultValue={user.phone} />
          <Button className="w-fit">Save</Button>
        </form>
      </Card>
      {(org.role === "owner" || org.role === "admin") && (
        <Card title="Organisation">
          <form onSubmit={submit(`/orgs/${org.id}/`, "PATCH", "Organisation saved.")} className="grid gap-4 sm:max-w-md">
            <Field label="Name" name="name" defaultValue={org.name} />
            <Field label="Billing email" name="billing_email" type="email" defaultValue={org.billing_email} />
            <Button className="w-fit">Save</Button>
          </form>
        </Card>
      )}
      <Card title="Change password">
        <form
          onSubmit={(e) => {
            submit("/auth/password/change/", "POST", "Password changed.")(e);
            e.currentTarget.reset();
          }}
          className="grid gap-4 sm:max-w-md"
        >
          <Field label="Current password" name="current_password" type="password" autoComplete="current-password" />
          <Field label="New password" name="new_password" type="password" required minLength={8} autoComplete="new-password" />
          <Button className="w-fit">Change password</Button>
        </form>
      </Card>
    </>
  );
}
