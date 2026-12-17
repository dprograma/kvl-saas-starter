"use client";

import { useCallback, useEffect, useState } from "react";
import { ActionButton, Badge, Notice, PageHeader, Panel, useAction } from "@/components/admin/kit";
import { ApiError } from "@/lib/api";
import { money, staff, type AdminPlan, type AdminPrice } from "@/lib/admin";

type PlanForm = { code: string; name: string; description: string; features: string; limits: string; is_active: boolean; is_default_trial: boolean; sort_order: number };

const EMPTY: PlanForm = { code: "", name: "", description: "", features: "", limits: "{}", is_active: true, is_default_trial: false, sort_order: 0 };

function toForm(p: AdminPlan): PlanForm {
  return { code: p.code, name: p.name, description: p.description, features: p.features.join("\n"), limits: JSON.stringify(p.limits, null, 2), is_active: p.is_active, is_default_trial: p.is_default_trial, sort_order: p.sort_order };
}

function toBody(f: PlanForm) {
  let limits: unknown;
  try {
    limits = JSON.parse(f.limits || "{}");
  } catch {
    throw new ApiError(400, { code: "limits", message: "Limits must be valid JSON, e.g. {\"seats\": 5, \"api\": true}." });
  }
  return { ...f, features: f.features.split("\n").map((x) => x.trim()).filter(Boolean), limits, sort_order: Number(f.sort_order) };
}

function PlanEditor({ initial, onSave, onCancel, busy }: { initial: PlanForm; onSave: (f: PlanForm) => void; onCancel: () => void; busy: boolean }) {
  const [f, setF] = useState(initial);
  const input = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm";
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <label className="text-sm"><span className="text-xs text-slate-500">Name</span><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={input} /></label>
      <label className="text-sm"><span className="text-xs text-slate-500">Code (used in code and URLs)</span><input required pattern="[a-z0-9-_]+" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className={input} /></label>
      <label className="text-sm sm:col-span-2"><span className="text-xs text-slate-500">Description</span><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={input} /></label>
      <label className="text-sm"><span className="text-xs text-slate-500">Features on the pricing page (one per line)</span><textarea rows={5} value={f.features} onChange={(e) => setF({ ...f, features: e.target.value })} className={input} /></label>
      <label className="text-sm"><span className="text-xs text-slate-500">Limits and feature flags (JSON)</span><textarea rows={5} value={f.limits} onChange={(e) => setF({ ...f, limits: e.target.value })} className={`${input} font-mono text-xs`} /></label>
      <div className="flex flex-wrap items-center gap-4 text-sm sm:col-span-2">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> On sale</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.is_default_trial} onChange={(e) => setF({ ...f, is_default_trial: e.target.checked })} /> New sign-ups trial this plan</label>
        <label className="flex items-center gap-2">Order <input type="number" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} className="w-16 rounded-lg border border-slate-300 px-2 py-1" /></label>
        <span className="flex-1" />
        <button type="button" onClick={onCancel} className="text-slate-500">Cancel</button>
        <button disabled={busy} className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white disabled:opacity-50">{busy ? "Saving…" : "Save plan"}</button>
      </div>
    </form>
  );
}

function PriceRow({ price, onChange, busy }: { price: AdminPrice; onChange: (body: Record<string, unknown>, msg: string) => void; busy: boolean }) {
  return (
    <tr className="text-sm">
      <td className="py-2 pr-4">{price.currency}</td>
      <td className="py-2 pr-4">{price.interval === "month" ? "Monthly" : "Yearly"}</td>
      <td className="py-2 pr-4 text-right">{money(price.amount, price.currency)}</td>
      <td className="py-2 pr-4 text-right">{price.subscribers}</td>
      <td className="py-2 pr-4"><Badge value={price.is_active ? "active" : "expired"} label={price.is_active ? "on sale" : "off"} /></td>
      <td className="py-2 text-right">
        <span className="inline-flex gap-2">
          {price.subscribers === 0 && (
            <ActionButton disabled={busy} onClick={() => {
              const v = prompt(`New amount in ${price.currency} (e.g. 15000 or 29.99)`, String(price.amount / 100));
              if (v) onChange({ amount: Math.round(Number(v) * 100) }, "Price updated.");
            }}>Edit amount</ActionButton>
          )}
          <ActionButton disabled={busy} onClick={() => onChange({ is_active: !price.is_active }, price.is_active ? "Price taken off sale." : "Price back on sale.")}>
            {price.is_active ? "Take off sale" : "Put on sale"}
          </ActionButton>
        </span>
      </td>
    </tr>
  );
}

function AddPrice({ onAdd, busy }: { onAdd: (body: Record<string, unknown>) => void; busy: boolean }) {
  const [currency, setCurrency] = useState("NGN");
  const [interval, setInterval] = useState("month");
  const [amount, setAmount] = useState("");
  return (
    <form className="mt-3 flex flex-wrap items-center gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); onAdd({ currency, interval, amount: Math.round(Number(amount) * 100) }); setAmount(""); }}>
      <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5">
        {["NGN", "USD", "GHS", "KES", "ZAR"].map((c) => <option key={c}>{c}</option>)}
      </select>
      <select value={interval} onChange={(e) => setInterval(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5">
        <option value="month">Monthly</option>
        <option value="year">Yearly</option>
      </select>
      <input required type="number" min="0.01" step="0.01" placeholder="Amount, e.g. 15000" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-44 rounded-lg border border-slate-300 px-3 py-1.5" />
      <button disabled={busy} className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium disabled:opacity-50">Add price</button>
    </form>
  );
}

export default function PlansPage() {
  const [plans, setPlans] = useState<AdminPlan[] | null>(null);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [loadError, setLoadError] = useState("");
  const { busy, error, message, run } = useAction();

  const load = useCallback(async () => {
    try {
      setPlans(await staff<AdminPlan[]>("/plans/"));
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : "Could not load plans.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = (id: number | "new", f: PlanForm) =>
    run("plan", async () => {
      const body = toBody(f);
      await staff(id === "new" ? "/plans/" : `/plans/${id}/`, { method: id === "new" ? "POST" : "PATCH", json: body });
      setEditing(null);
      await load();
    }, "Plan saved.");

  const isBusy = busy !== null;

  return (
    <>
      <PageHeader
        title="Plans & prices"
        subtitle="Prices that customers pay can't change amount; add a new price and take the old one off sale. Existing customers keep their price."
        actions={<ActionButton tone="primary" onClick={() => setEditing("new")}>New plan</ActionButton>}
      />
      {loadError && <Notice>{loadError}</Notice>}
      {error && <Notice>{error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      {editing === "new" && (
        <Panel title="New plan">
          <PlanEditor initial={EMPTY} busy={isBusy} onCancel={() => setEditing(null)} onSave={(f) => save("new", f)} />
        </Panel>
      )}
      {!plans && !loadError && <p className="text-sm text-slate-500">Loading…</p>}
      {plans?.map((plan) => (
        <Panel
          key={plan.id}
          title={`${plan.name} (${plan.code})`}
          actions={
            <span className="flex items-center gap-2">
              {plan.is_default_trial && <Badge value="trialing" label="trial plan" />}
              <Badge value={plan.is_active ? "active" : "expired"} label={plan.is_active ? "on sale" : "hidden"} />
              <ActionButton onClick={() => setEditing(editing === plan.id ? null : plan.id)}>{editing === plan.id ? "Close" : "Edit"}</ActionButton>
            </span>
          }
        >
          {editing === plan.id ? (
            <PlanEditor initial={toForm(plan)} busy={isBusy} onCancel={() => setEditing(null)} onSave={(f) => save(plan.id, f)} />
          ) : (
            <>
              {plan.description && <p className="mb-2 text-sm text-slate-600">{plan.description}</p>}
              {plan.features.length > 0 && <p className="mb-2 text-xs text-slate-500">{plan.features.join(" · ")}</p>}
              <p className="mb-3 font-mono text-xs text-slate-500">limits: {JSON.stringify(plan.limits)}</p>
            </>
          )}
          <table className="w-full">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-1 pr-4 font-medium">Currency</th>
                <th className="py-1 pr-4 font-medium">Interval</th>
                <th className="py-1 pr-4 text-right font-medium">Amount</th>
                <th className="py-1 pr-4 text-right font-medium">Customers</th>
                <th className="py-1 pr-4 font-medium">Status</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plan.prices.map((price) => (
                <PriceRow key={price.id} price={price} busy={isBusy}
                  onChange={(body, msg) => run(`price-${price.id}`, async () => {
                    await staff(`/prices/${price.id}/`, { method: "PATCH", json: body });
                    await load();
                  }, msg)} />
              ))}
            </tbody>
          </table>
          <AddPrice busy={isBusy} onAdd={(body) => run("add-price", async () => {
            await staff(`/plans/${plan.id}/prices/`, { method: "POST", json: body });
            await load();
          }, "Price added.")} />
        </Panel>
      ))}
    </>
  );
}
