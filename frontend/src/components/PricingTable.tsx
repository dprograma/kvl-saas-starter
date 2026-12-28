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
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-center gap-3 text-sm">
        <div className="inline-flex rounded-md border border-ink bg-card p-1">
          {(["month", "year"] as const).map((i) => (
            <button
              key={i}
              onClick={() => setInterval(i)}
              className={`rounded px-4 py-1.5 font-semibold transition ${interval === i ? "bg-ink text-paper" : "text-stone-600 hover:text-ink"}`}
            >
              {i === "month" ? "Monthly" : (
                <>Yearly <span className={interval === i ? "text-brand-300" : "text-brand-600"}>· 2 months free</span></>
              )}
            </button>
          ))}
        </div>
        {currencies.length > 1 && (
          <div className="inline-flex rounded-md border border-ink bg-card p-1">
            {currencies.map((c) => (
              <button
                key={c}
                onClick={() => setCurrency(c)}
                className={`rounded px-3 py-1.5 font-semibold transition ${currency === c ? "bg-brand-500 text-white" : "text-stone-600 hover:text-ink"}`}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid items-stretch gap-6 md:grid-cols-3">
        {visible.map((plan) => {
          const price = plan.prices.find((p) => p.interval === interval && p.currency === currency)!;
          const current = price.id === currentPriceId;
          const hot = plan.code === featured && !current;
          return (
            <div
              key={plan.code}
              className={`relative flex flex-col rounded-lg border border-ink p-7 transition hover:-translate-y-1 ${
                hot ? "bg-adire text-paper shadow-hard md:-my-3 md:py-10" : current ? "bg-brand-50 shadow-hard" : "bg-card shadow-hard-sm"
              }`}
            >
              {(hot || current) && (
                <span className={`absolute -top-3 right-6 rounded-sm border border-ink px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${hot ? "bg-brand-400 text-ink" : "bg-ink text-paper"}`}>
                  {current ? "Your plan" : "Most popular"}
                </span>
              )}
              <h3 className="font-display text-2xl font-semibold">{plan.name}</h3>
              <p className={`mt-1 text-sm ${hot ? "text-paper/70" : "text-stone-600"}`}>{plan.description}</p>
              <p className="mt-6 flex items-baseline gap-1.5">
                <span className="font-display text-5xl font-semibold tracking-tight">{formatMoney(price.amount, price.currency)}</span>
                <span className={`text-sm ${hot ? "text-paper/70" : "text-stone-500"}`}>/{interval === "month" ? "mo" : "yr"}</span>
              </p>
              <ul className={`mt-7 flex-1 space-y-3 border-t border-dashed pt-6 text-sm ${hot ? "border-paper/30" : "border-stone-300"}`}>
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <span className={`mt-1.5 h-1.5 w-3 shrink-0 rounded-full ${hot ? "bg-brand-300" : "bg-brand-500"}`} />
                    {f}
                  </li>
                ))}
              </ul>
              <button
                disabled={current || disabled || busyPriceId === price.id}
                onClick={() => onChoose(price, plan)}
                className={`mt-8 rounded-md border px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  hot
                    ? "border-ink bg-brand-400 text-ink hover:bg-brand-300"
                    : current
                      ? "border-stone-300 bg-transparent text-stone-500"
                      : "border-ink bg-ink text-paper hover:bg-stone-800"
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
