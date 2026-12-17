"use client";

import { useEffect, useState } from "react";
import { ActionButton, Notice, useAction } from "@/components/admin/kit";
import { staff, type AdminSubscription } from "@/lib/admin";

type PriceOption = { id: number; label: string; currency: string };

/** Staff actions on one subscription. Every action is written to the audit log. */
export function SubscriptionActions({ sub, onDone }: { sub: AdminSubscription; onDone: () => void }) {
  const { busy, error, message, run } = useAction();
  const [extendDays, setExtendDays] = useState(7);
  const [prices, setPrices] = useState<PriceOption[]>([]);
  const [priceId, setPriceId] = useState("");

  useEffect(() => {
    staff<PriceOption[]>("/prices/").then(setPrices).catch(() => setPrices([]));
  }, []);

  const act = (name: string, body: Record<string, unknown> = {}, success = "Done.") =>
    run(name, async () => {
      await staff(`/subscriptions/${sub.id}/${name}/`, { method: "POST", json: body });
      onDone();
    }, success);

  const disabled = busy !== null;
  const canCharge = (sub.status === "past_due" || sub.status === "active") && sub.has_payment_method;

  return (
    <div className="space-y-3">
      {error && <Notice>{error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        {canCharge && (
          <ActionButton tone="primary" busy={busy === "retry-now"} disabled={disabled}
            onClick={() => confirm("Charge the saved card now?") && act("retry-now", {}, "Charge attempted. See payments for the result.")}>
            Charge saved card now
          </ActionButton>
        )}
        <span className="inline-flex items-center gap-1">
          <input type="number" min={1} max={365} value={extendDays} onChange={(e) => setExtendDays(Number(e.target.value))}
            className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
          <ActionButton busy={busy === "extend"} disabled={disabled}
            onClick={() => {
              const reason = prompt(`Why extend by ${extendDays} days? (shown in the audit log)`);
              if (reason !== null) act("extend", { days: extendDays, reason }, `Extended by ${extendDays} days.`);
            }}>
            {sub.status === "trialing" ? "Extend trial" : "Add free days"}
          </ActionButton>
        </span>
        {(sub.status === "active" || sub.status === "past_due") &&
          (sub.cancel_at_period_end ? (
            <ActionButton busy={busy === "resume"} disabled={disabled} onClick={() => act("resume", {}, "Subscription will renew again.")}>
              Undo cancellation
            </ActionButton>
          ) : (
            <ActionButton busy={busy === "cancel"} disabled={disabled}
              onClick={() => confirm("Cancel at the end of the current period?") && act("cancel", {}, "Will end at period end.")}>
              Cancel at period end
            </ActionButton>
          ))}
        {sub.status !== "expired" && (
          <ActionButton tone="danger" busy={busy === "end-now"} disabled={disabled}
            onClick={() => {
              const reason = prompt("End this subscription now? Access stops immediately. Reason:");
              if (reason !== null) act("end-now", { reason }, "Subscription ended.");
            }}>
            End now
          </ActionButton>
        )}
      </div>
      {sub.status !== "expired" && (
        <div className="flex flex-wrap items-center gap-2">
          <select value={priceId} onChange={(e) => setPriceId(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">Change plan to…</option>
            {prices
              .filter((p) => p.currency === sub.price.currency && p.id !== sub.price.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
          </select>
          <ActionButton busy={busy === "change-plan"} disabled={disabled || !priceId}
            onClick={() => act("change-plan", { price_id: Number(priceId) }, sub.status === "trialing" ? "Trial plan changed." : "Plan change scheduled for next renewal.")}>
            Apply
          </ActionButton>
          <span className="text-xs text-slate-500">{sub.status === "trialing" ? "Applies now." : "Applies at the next renewal."}</span>
        </div>
      )}
    </div>
  );
}
