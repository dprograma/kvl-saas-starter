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

  const visible = plans.filter((p) => p.prices.some((x) => x.interval === interval && x.currency === currency));
  const featured = visible.length === 3 ? visible[1].code : null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-center gap-3 text-sm">
        <div className="inline-flex rounded-full border border-slate-200 bg-white p-1 shadow-sm">
          {(["month", "year"] as const).map((i) => (
            <button
              key={i}
              onClick={() => setInterval(i)}
              className={`rounded-full px-4 py-1.5 font-medium transition ${interval === i ? "bg-slate-900 text-white shadow" : "text-slate-600 hover:text-slate-900"}`}
            >
              {i === "month" ? "Monthly" : (
                <>Yearly <span className={interval === i ? "text-emerald-300" : "text-emerald-600"}>· 2 months free</span></>
              )}
            </button>
          ))}
        </div>
        {currencies.length > 1 && (
          <div className="inline-flex rounded-full border border-slate-200 bg-white p-1 shadow-sm">
            {currencies.map((c) => (
              <button
                key={c}
                onClick={() => setCurrency(c)}
                className={`rounded-full px-3 py-1.5 font-medium transition ${currency === c ? "bg-emerald-600 text-white shadow" : "text-slate-600 hover:text-slate-900"}`}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid gap-5 md:grid-cols-3">
        {visible.map((plan) => {
          const price = plan.prices.find((p) => p.interval === interval && p.currency === currency)!;
          const current = price.id === currentPriceId;
          const hot = plan.code === featured;
          return (
            <div
              key={plan.code}
              className={`relative flex flex-col rounded-2xl border bg-white p-6 transition hover:-translate-y-0.5 hover:shadow-lg ${
                current
                  ? "border-emerald-500 shadow-md ring-4 ring-emerald-100"
                  : hot
                    ? "border-emerald-500/60 shadow-lg shadow-emerald-900/10"
                    : "border-slate-200 shadow-sm"
              }`}
            >
              {(hot || current) && (
                <span className="absolute -top-3 left-6 rounded-full bg-gradient-to-r from-emerald-500 to-emerald-600 px-3 py-0.5 text-xs font-semibold text-white shadow">
                  {current ? "Your plan" : "Most popular"}
                </span>
              )}
              <h3 className="text-lg font-semibold text-slate-900">{plan.name}</h3>
              <p className="mt-1 text-sm text-slate-500">{plan.description}</p>
              <p className="mt-5 flex items-baseline gap-1">
                <span className="text-4xl font-bold tracking-tight text-slate-900">{formatMoney(price.amount, price.currency)}</span>
                <span className="text-sm text-slate-500">/{interval === "month" ? "month" : "year"}</span>
              </p>
              <ul className="mt-6 flex-1 space-y-3 border-t border-slate-100 pt-6 text-sm text-slate-700">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-100 text-[10px] font-bold text-emerald-700">✓</span>
                    {f}
                  </li>
                ))}
              </ul>
              <button
                disabled={current || disabled || busyPriceId === price.id}
                onClick={() => onChoose(price, plan)}
                className={`mt-8 rounded-lg px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  hot && !current
                    ? "bg-gradient-to-b from-emerald-500 to-emerald-600 text-white shadow-sm shadow-emerald-700/20 hover:from-emerald-600 hover:to-emerald-700"
                    : current
                      ? "bg-slate-100 text-slate-500"
                      : "bg-slate-900 text-white hover:bg-slate-800"
                }`}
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
