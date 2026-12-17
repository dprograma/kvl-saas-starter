"use client";

import { useEffect, useState } from "react";
import { api, formatMoney } from "@/lib/api";
import type { Plan, Price } from "@/lib/types";

type Props = {
  currentPriceId?: number;
  onChoose: (price: Price, plan: Plan) => void;
  actionLabel?: (plan: Plan, price: Price) => string;
  busyPriceId?: number | null;
  /** Disable every button, e.g. while another billing action is running. */
  disabled?: boolean;
};

export function PricingTable({ currentPriceId, onChoose, actionLabel, busyPriceId, disabled }: Props) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [interval, setInterval] = useState<"month" | "year">("month");
  const [currency, setCurrency] = useState("NGN");

  useEffect(() => {
    api<Plan[]>("/billing/plans/").then(setPlans).catch(() => setPlans([]));
  }, []);

  const currencies = Array.from(new Set(plans.flatMap((p) => p.prices.map((x) => x.currency))));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-center gap-3 text-sm">
        <div className="inline-flex rounded-lg border border-slate-200 p-1">
          {(["month", "year"] as const).map((i) => (
            <button
              key={i}
              onClick={() => setInterval(i)}
              className={`rounded-md px-3 py-1 ${interval === i ? "bg-emerald-600 text-white" : "text-slate-600"}`}
            >
              {i === "month" ? "Monthly" : "Yearly (2 months free)"}
            </button>
          ))}
        </div>
        {currencies.length > 1 && (
          <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1">
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((plan) => {
          const price = plan.prices.find((p) => p.interval === interval && p.currency === currency);
          if (!price) return null;
          const current = price.id === currentPriceId;
          return (
            <div key={plan.code} className={`flex flex-col rounded-xl border bg-white p-6 ${current ? "border-emerald-500 ring-2 ring-emerald-100" : "border-slate-200"}`}>
              <h3 className="font-semibold">{plan.name}</h3>
              <p className="mt-1 text-sm text-slate-600">{plan.description}</p>
              <p className="mt-4 text-3xl font-bold">
                {formatMoney(price.amount, price.currency)}
                <span className="text-sm font-normal text-slate-500">/{interval === "month" ? "mo" : "yr"}</span>
              </p>
              <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-700">
                {plan.features.map((f) => (
                  <li key={f}>✓ {f}</li>
                ))}
              </ul>
              <button
                disabled={current || disabled || busyPriceId === price.id}
                onClick={() => onChoose(price, plan)}
                className="mt-6 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:bg-slate-300"
              >
                {current ? "Current plan" : busyPriceId === price.id ? "Please wait…" : actionLabel?.(plan, price) ?? "Choose plan"}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
