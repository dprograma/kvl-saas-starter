"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Alert, Card } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Payment } from "@/lib/types";

function Callback() {
  const reference = useSearchParams().get("reference") ?? "";
  const { org } = useAuth();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (!org || !reference || started.current) return;
    started.current = true;
    let tries = 0;
    const check = async () => {
      try {
        const r = await api<{ payment: Payment }>(`/billing/${org.id}/verify/`, { method: "POST", json: { reference } });
        setPayment(r.payment);
        if (r.payment.state === "pending" && tries++ < 5) setTimeout(check, 3000);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "Could not confirm the payment.");
      }
    };
    check();
  }, [org, reference]);

  return (
    <Card title="Payment">
      {error && <Alert>{error}</Alert>}
      {!error && (!payment || payment.state === "pending") && <p className="text-sm text-slate-600">Confirming your payment…</p>}
      {payment?.state === "success" && <Alert kind="success">Payment received. Your {payment.plan_name} plan is active.</Alert>}
      {payment?.state === "refunded" && <Alert kind="success">Your new card is saved. The small verification charge has been refunded.</Alert>}
      {payment?.state === "failed" && <Alert>Payment failed: {payment.failure_reason || "please try again."}</Alert>}
      <Link href="/settings/billing" className="mt-4 inline-block text-sm text-emerald-700">Back to billing</Link>
    </Card>
  );
}

export default function CallbackPage() {
  return (
    <Suspense>
      <Callback />
    </Suspense>
  );
}
