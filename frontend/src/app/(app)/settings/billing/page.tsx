"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PricingTable } from "@/components/PricingTable";
import { Alert, Button, Card, Badge, PageHeader } from "@/components/ui";
import { api, ApiError, formatDate, formatMoney } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Payment, Price, Subscription } from "@/lib/types";

const STATUS_TONE: Record<Subscription["status"], "blue" | "green" | "red" | "gray"> = {
  trialing: "blue",
  active: "green",
  past_due: "red",
  cancelled: "gray",
  expired: "gray",
};
const PAY_TONE: Record<string, "green" | "red" | "amber" | "purple"> = { success: "green", failed: "red", pending: "amber", refunded: "purple" };

const STATUS_LABEL: Record<Subscription["status"], string> = {
  trialing: "Free trial",
  active: "Active",
  past_due: "Payment failed",
  cancelled: "Cancelled",
  expired: "Ended",
};

export default function BillingPage() {
  const { org } = useAuth();
  const [sub, setSub] = useState<Subscription | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | number | null>(null);
  // Set synchronously, so a second click before React re-renders is ignored.
  const inFlight = useRef(false);
  const canManage = org?.role === "owner" || org?.role === "admin";

  const load = useCallback(async () => {
    if (!org) return;
    const r = await api<{ subscription: Subscription | null }>(`/billing/${org.id}/subscription/`);
    setSub(r.subscription);
    if (canManage) setPayments(await api<Payment[]>(`/billing/${org.id}/payments/`));
  }, [org, canManage]);

  useEffect(() => {
    load().catch(() => setError("Could not load billing."));
  }, [load]);

  // Coming back from the gateway with the browser's Back button restores this
  // page from memory, still locked. Unlock it and refresh.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      inFlight.current = false;
      setBusy(null);
      load().catch(() => undefined);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [load]);

  /** Run one billing action at a time. `leaving` keeps the page locked while the browser goes to the gateway. */
  async function run(key: string | number, fn: () => Promise<unknown>, leaving = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(key);
    setError("");
    setNotice("");
    let navigating = false;
    try {
      await fn();
      navigating = leaving;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong.");
    } finally {
      if (!navigating) {
        inFlight.current = false;
        setBusy(null);
      }
    }
  }

  const redirect = (path: string, key: string | number = path, body?: unknown) =>
    run(
      key,
      async () => {
        const r = await api<{ authorization_url: string }>(`/billing/${org!.id}/${path}/`, { method: "POST", json: body ?? {} });
        window.location.href = r.authorization_url;
      },
      true,
    );

  const hasPaidPlan = sub && sub.has_payment_method && (sub.status === "active" || sub.status === "past_due");

  function choose(price: Price) {
    if (hasPaidPlan) {
      run(price.id, async () => {
        const updated = await api<Subscription>(`/billing/${org!.id}/change-plan/`, { method: "POST", json: { price_id: price.id } });
        setSub(updated);
        setNotice(updated.pending_plan ? `You'll move to ${updated.pending_plan.name} on ${formatDate(updated.current_period_end)}.` : "Plan change cancelled.");
      });
    } else {
      redirect("checkout", price.id, { price_id: price.id });
    }
  }

  if (!org) return null;

  return (
    <>
      <PageHeader title="Billing" subtitle="Your plan, payment method and invoices." />
      {error && <Alert>{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}
      {!canManage && <Alert kind="info">Only owners and admins can change billing.</Alert>}

      {sub && (
        <Card title="Current plan">
          <dl className="grid gap-4 text-sm sm:grid-cols-3 [&>div]:rounded-md [&>div]:border [&>div]:border-line [&>div]:bg-paper [&>div]:p-4">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wider text-stone-500">Plan</dt>
              <dd className="mt-1 font-semibold">
                {sub.plan.name} · {formatMoney(sub.price.amount, sub.price.currency)}/{sub.price.interval === "month" ? "mo" : "yr"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wider text-stone-500">Status</dt>
              <dd className="mt-1 font-semibold"><Badge tone={STATUS_TONE[sub.status]}>{STATUS_LABEL[sub.status]}</Badge>{sub.cancel_at_period_end ? " (ends at period end)" : ""}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wider text-stone-500">{sub.status === "trialing" ? "Trial ends" : sub.cancel_at_period_end ? "Access until" : "Renews on"}</dt>
              <dd className="mt-1 font-semibold">{formatDate(sub.current_period_end)}</dd>
            </div>
            {sub.has_payment_method && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wider text-stone-500">Card</dt>
                <dd className="mt-1 font-semibold capitalize">{sub.card_brand} •••• {sub.card_last4} {sub.card_exp && `(exp ${sub.card_exp})`}</dd>
              </div>
            )}
            {sub.pending_plan && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wider text-stone-500">Scheduled change</dt>
                <dd className="mt-1 font-semibold">To {sub.pending_plan.name} at next renewal</dd>
              </div>
            )}
          </dl>
          {sub.status === "past_due" && (
            <div className="mt-4">
              <Alert>Your last payment failed. We&apos;ll retry on {formatDate(sub.next_retry_at)}, or you can pay now.</Alert>
            </div>
          )}
          {canManage && (
            <div className="mt-6 flex flex-wrap gap-2">
              {(sub.status === "past_due" || sub.status === "expired") && sub.has_payment_method && (
                <Button loading={busy === "pay-now"} disabled={busy !== null} onClick={() => redirect("pay-now")}>Pay now</Button>
              )}
              {sub.status === "active" && (
                <Button variant="secondary" loading={busy === "update-card"} disabled={busy !== null} onClick={() => redirect("update-card")}>Update card</Button>
              )}
              {hasPaidPlan && org.role === "owner" && (sub.cancel_at_period_end ? (
                <Button variant="secondary" loading={busy === "resume"} disabled={busy !== null} onClick={() => run("resume", async () => setSub(await api(`/billing/${org.id}/resume/`, { method: "POST" })))}>
                  Keep my subscription
                </Button>
              ) : (
                <Button
                  variant="danger"
                  loading={busy === "cancel"}
                  disabled={busy !== null}
                  onClick={() => confirm("Cancel at the end of this billing period?") && run("cancel", async () => setSub(await api(`/billing/${org.id}/cancel/`, { method: "POST" })))}
                >
                  Cancel subscription
                </Button>
              ))}
            </div>
          )}
        </Card>
      )}

      {canManage && (
        <Card title={hasPaidPlan ? "Change plan" : "Choose a plan"}>
          <PricingTable
            currentPriceId={hasPaidPlan ? sub!.price.id : undefined}
            busyPriceId={typeof busy === "number" ? busy : null}
            disabled={busy !== null}
            onChoose={choose}
            actionLabel={(plan, price) =>
              hasPaidPlan ? (sub!.pending_price?.id === price.id ? "Scheduled" : `Switch to ${plan.name}`) : `Pay with ${price.currency === "NGN" ? "Paystack" : "card"}`
            }
          />
          {hasPaidPlan && <p className="mt-4 text-xs text-stone-500">Plan changes take effect at your next renewal.</p>}
        </Card>
      )}

      {canManage && payments.length > 0 && (
        <Card title="Payment history">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-stone-500">
                <tr>
                  <th className="py-2">Date</th>
                  <th>Description</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Reference</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className="border-t border-stone-100">
                    <td className="py-3">{formatDate(p.paid_at ?? p.created_at)}</td>
                    <td>{p.plan_name} ({p.purpose.replace("_", " ")})</td>
                    <td>{formatMoney(p.amount, p.currency)}</td>
                    <td title={p.failure_reason}><Badge tone={PAY_TONE[p.state] ?? "gray"}>{p.state}</Badge></td>
                    <td className="font-mono text-xs text-stone-500">{p.reference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
