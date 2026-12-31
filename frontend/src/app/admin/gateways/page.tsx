"use client";

import { useCallback, useEffect, useState } from "react";
import { ActionButton, Badge, Notice, PageHeader, Panel, useAction } from "@/components/admin/kit";
import { ApiError } from "@/lib/api";
import { staff, when, type AdminGateway, type GatewayOverview, type GatewayScope } from "@/lib/admin";
import { useAuth } from "@/lib/auth";

const SCOPES: [GatewayScope, string][] = [
  ["local", "Local only"],
  ["international", "International only"],
  ["both", "Local and international"],
];

function GatewayCard({ g, local, canEdit, busy, onSave }: {
  g: AdminGateway;
  local: string;
  canEdit: boolean;
  busy: boolean;
  onSave: (body: Partial<Pick<AdminGateway, "enabled" | "scope" | "priority">>, msg: string) => void;
}) {
  const [scope, setScope] = useState<GatewayScope>(g.scope);
  const [priority, setPriority] = useState(String(g.priority));
  const [confirmOff, setConfirmOff] = useState(false);
  useEffect(() => {
    setScope(g.scope);
    setPriority(String(g.priority));
    setConfirmOff(false);
  }, [g.scope, g.priority, g.enabled]);

  const dirty = scope !== g.scope || Number(priority) !== g.priority;
  const scopeHint = scope === "local" ? `${local} payments` : scope === "international" ? `payments in currencies other than ${local}` : "all payments";

  const toggle = () => {
    if (g.enabled && g.active_subscriptions > 0 && !confirmOff) {
      setConfirmOff(true);
      return;
    }
    onSave({ enabled: !g.enabled }, g.enabled ? `${g.label} switched off for new payments.` : `${g.label} switched on.`);
  };

  return (
    <Panel
      title={g.label}
      actions={
        <span className="flex items-center gap-2">
          {!g.configured && <Badge value="flagged" label="keys missing" />}
          <Badge value={g.enabled ? "active" : "expired"} label={g.enabled ? "on" : "off"} />
          {canEdit && (
            <ActionButton tone={g.enabled ? "danger" : "primary"} disabled={busy || (!g.enabled && !g.configured)} onClick={toggle}>
              {g.enabled ? "Switch off" : "Switch on"}
            </ActionButton>
          )}
        </span>
      }
    >
      {confirmOff && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {g.active_subscriptions} customer{g.active_subscriptions === 1 ? " has" : "s have"} a saved card with {g.label}. Their renewals will
          keep charging through {g.label}; only new checkouts move. Customers move when they update their card.
          <span className="mt-2 flex gap-2">
            <ActionButton tone="danger" disabled={busy} onClick={toggle}>Switch off anyway</ActionButton>
            <ActionButton onClick={() => setConfirmOff(false)}>Keep it on</ActionButton>
          </span>
        </div>
      )}
      <div className="grid gap-4 text-sm sm:grid-cols-3">
        <label>
          <span className="text-xs text-slate-500">Handles</span>
          <select disabled={!canEdit} value={scope} onChange={(e) => setScope(e.target.value as GatewayScope)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 disabled:bg-slate-50">
            {SCOPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <span className="mt-1 block text-xs text-slate-500">Takes {scopeHint}.</span>
        </label>
        <label>
          <span className="text-xs text-slate-500">Priority (lower is tried first)</span>
          <input disabled={!canEdit} type="number" min={0} max={1000} value={priority} onChange={(e) => setPriority(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 disabled:bg-slate-50" />
        </label>
        <div>
          <span className="text-xs text-slate-500">Customers on saved cards</span>
          <div className="mt-1 py-1.5">{g.active_subscriptions}</div>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">Supports {g.currencies.join(", ")}. Last changed {when(g.updated_at)}.</p>
      {!g.configured && (
        <p className="mt-2 text-xs text-amber-800">
          Add {g.missing_settings.join(", ")} to the server&apos;s environment (GitHub Environment secrets or <code>.env</code>) and redeploy to use {g.label}.
        </p>
      )}
      {canEdit && dirty && (
        <div className="mt-4 flex gap-2">
          <ActionButton tone="primary" disabled={busy} onClick={() => onSave({ scope, priority: Number(priority) }, `${g.label} updated.`)}>Save changes</ActionButton>
          <ActionButton onClick={() => { setScope(g.scope); setPriority(String(g.priority)); }}>Cancel</ActionButton>
        </div>
      )}
    </Panel>
  );
}

export default function GatewaysPage() {
  const { user } = useAuth();
  const [data, setData] = useState<GatewayOverview | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const { busy, error, message, run } = useAction();
  const canEdit = Boolean(user?.is_superuser);

  const load = useCallback(async () => {
    try {
      setData(await staff<GatewayOverview>("/gateways/"));
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : "Could not load gateways.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = (name: string, body: object, msg: string) =>
    run(`gw-${name}`, async () => {
      const result = await staff<GatewayOverview>(`/gateways/${name}/`, { method: "PATCH", json: body });
      setData(result);
      setWarnings(result.warnings ?? []);
    }, msg);

  return (
    <>
      <PageHeader
        title="Payment gateways"
        subtitle={
          <>
            Choose which gateway takes local payments ({data?.local_currency ?? "NGN"}) and which takes international ones. Changes apply to new
            checkouts and card updates. Renewals stay on the gateway that holds each customer&apos;s card. API keys live in the server&apos;s
            environment, never here.
          </>
        }
      />
      {loadError && <Notice>{loadError}</Notice>}
      {error && <Notice>{error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      {warnings.map((w) => <Notice key={w}>{w}</Notice>)}
      {!canEdit && data && <p className="text-sm text-slate-500">Only a superuser can change gateways.</p>}
      {!data && !loadError && <p className="text-sm text-slate-500">Loading…</p>}
      {data && (
        <Panel title="Where new payments go">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-1 pr-4 font-medium">Currency</th>
                <th className="py-1 pr-4 font-medium">Type</th>
                <th className="py-1 font-medium">Gateway</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.routing.map((r) => (
                <tr key={r.currency}>
                  <td className="py-2 pr-4">{r.currency}</td>
                  <td className="py-2 pr-4 capitalize">{r.scope}</td>
                  <td className="py-2">
                    {r.gateway ? (data.gateways.find((g) => g.name === r.gateway)?.label ?? r.gateway) : <Badge value="failed" label="none: prices hidden" />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-slate-500">Only currencies with an active price are listed. Add prices in Plans &amp; prices.</p>
        </Panel>
      )}
      {data?.gateways.filter((g) => g.installed).map((g) => (
        <GatewayCard key={g.name} g={g} local={data.local_currency} canEdit={canEdit} busy={busy !== null}
          onSave={(body, msg) => save(g.name, body, msg)} />
      ))}
      <p className="text-xs text-slate-500">
        To add another gateway, write an adapter in <code>backend/apps/billing/gateways/</code> and register it. It appears here switched off.
      </p>
    </>
  );
}
