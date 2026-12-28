"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { PricingTable } from "@/components/PricingTable";
import { Logo } from "@/components/ui";

// Everything on this page is placeholder marketing copy. Replace it with your product's story.

const FEATURES: { title: string; body: string; icon: ReactNode }[] = [
  {
    title: "Pay your way",
    body: "Monthly or yearly, in naira through Paystack or dollars through Flutterwave.",
    icon: <path d="M3 7h18v10H3zM3 11h18M7 15h3" />,
  },
  {
    title: "Never lose a renewal",
    body: "Saved cards renew automatically, and failed payments are retried for a week.",
    icon: <path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5" />,
  },
  {
    title: "Built for teams",
    body: "Invite your staff as owners, admins or members and control who can do what.",
    icon: <path d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19a6 6 0 0 1 12 0M16 11a3 3 0 1 0 0-6M21 19a6 6 0 0 0-4-5.6" />,
  },
  {
    title: "Every change on record",
    body: "An activity log shows who changed what and when, across billing and your team.",
    icon: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  },
  {
    title: "Secure by default",
    body: "Encrypted card tokens, signed webhooks and protection against double charges.",
    icon: <path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM9 12l2 2 4-4" />,
  },
  {
    title: "Start in minutes",
    body: "Sign up with email or Google and get a 14-day free trial. No card needed.",
    icon: <path d="M13 3L4 14h7l-1 7 9-11h-7z" />,
  },
];

export default function Home() {
  const router = useRouter();
  const name = process.env.NEXT_PUBLIC_APP_NAME || "KVL SaaS";
  return (
    <main className="bg-white">
      <div className="bg-hero relative overflow-hidden text-white">
        <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5">
          <Logo dark />
          <nav className="flex items-center gap-2 text-sm sm:gap-6">
            <a href="#features" className="hidden text-slate-300 hover:text-white sm:block">Features</a>
            <a href="#pricing" className="hidden text-slate-300 hover:text-white sm:block">Pricing</a>
            <Link href="/login" className="px-2 text-slate-300 hover:text-white">Sign in</Link>
            <Link href="/register" className="rounded-lg bg-white px-4 py-2 font-semibold text-slate-900 shadow hover:bg-slate-100">
              Start free trial
            </Link>
          </nav>
        </header>

        <section className="mx-auto max-w-4xl px-4 pb-16 pt-16 text-center sm:pt-24">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-emerald-200 backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Paystack + Flutterwave payments built in
          </span>
          <h1 className="mt-6 text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
            Run your business on <span className="text-gradient">one simple tool</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-300">
            Replace this with your product&apos;s promise. Pay monthly or yearly in naira or dollars with Paystack or Flutterwave.
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/register"
              className="rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 px-6 py-3.5 font-semibold text-white shadow-lg shadow-emerald-900/40 hover:from-emerald-500 hover:to-emerald-700"
            >
              Start your 14-day free trial
            </Link>
            <a href="#pricing" className="rounded-xl border border-white/15 bg-white/5 px-6 py-3.5 font-semibold text-white backdrop-blur hover:bg-white/10">
              See pricing
            </a>
          </div>
          <p className="mt-4 text-xs text-slate-400">No card needed · Cancel anytime</p>
        </section>

        <ProductPreview />
      </div>

      <section id="features" className="mx-auto max-w-6xl px-4 py-24">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-emerald-600">Features</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Everything you need to get paid</h2>
          <p className="mt-4 text-slate-500">Describe what your product does here. These cards are a starting point.</p>
        </div>
        <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-emerald-50 to-emerald-100 text-emerald-700 ring-1 ring-emerald-200 transition group-hover:from-emerald-500 group-hover:to-emerald-600 group-hover:text-white">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  {f.icon}
                </svg>
              </span>
              <h3 className="mt-5 font-semibold text-slate-900">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-500">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="pricing" className="bg-canvas border-y border-slate-200/70 px-4 py-24">
        <div className="mx-auto max-w-5xl">
          <div className="mx-auto mb-12 max-w-2xl text-center">
            <p className="text-sm font-semibold uppercase tracking-wider text-emerald-600">Pricing</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Simple plans that grow with you</h2>
            <p className="mt-4 text-slate-500">Every plan starts with a 14-day free trial.</p>
          </div>
          <PricingTable onChoose={() => router.push("/register")} actionLabel={() => "Start free trial"} />
        </div>
      </section>

      <section className="px-4 py-24">
        <div className="bg-hero mx-auto max-w-5xl overflow-hidden rounded-3xl px-8 py-14 text-center text-white shadow-2xl shadow-slate-900/20">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Ready to get started?</h2>
          <p className="mx-auto mt-3 max-w-xl text-slate-300">Create your account in under a minute and try every feature free for 14 days.</p>
          <Link href="/register" className="mt-8 inline-block rounded-xl bg-white px-6 py-3.5 font-semibold text-slate-900 shadow hover:bg-slate-100">
            Start your free trial
          </Link>
        </div>
      </section>

      <footer className="border-t border-slate-200">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-slate-500 sm:flex-row">
          <Logo />
          <nav className="flex gap-6">
            <a href="#features" className="hover:text-slate-900">Features</a>
            <a href="#pricing" className="hover:text-slate-900">Pricing</a>
            <Link href="/login" className="hover:text-slate-900">Sign in</Link>
          </nav>
          <p>© {new Date().getFullYear()} {name}</p>
        </div>
      </footer>
    </main>
  );
}

/** A stylised app window under the hero. Swap it for a real screenshot of your product. */
function ProductPreview() {
  const bars = [38, 52, 45, 61, 58, 72, 66, 80, 76, 88, 84, 96];
  return (
    <div className="mx-auto max-w-5xl px-4 pb-0">
      <div className="translate-y-6 rounded-t-2xl border border-white/10 bg-white/5 p-2 pb-0 shadow-2xl shadow-black/40 backdrop-blur">
        <div className="rounded-t-xl bg-white text-slate-900">
          <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <span className="h-3 w-3 rounded-full bg-red-400" />
            <span className="h-3 w-3 rounded-full bg-amber-400" />
            <span className="h-3 w-3 rounded-full bg-emerald-400" />
            <span className="ml-4 hidden rounded-md bg-slate-100 px-3 py-1 text-xs text-slate-500 sm:block">app.yourproduct.com/dashboard</span>
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-3">
            {[
              ["Revenue this month", "₦4,820,000", "+18%"],
              ["Active customers", "1,284", "+64"],
              ["Renewals recovered", "₦612,500", "+9%"],
            ].map(([k, v, d]) => (
              <div key={k} className="rounded-xl border border-slate-100 bg-slate-50/60 p-4 text-left">
                <p className="text-xs text-slate-500">{k}</p>
                <p className="mt-1 text-2xl font-bold tracking-tight">{v}</p>
                <p className="mt-1 text-xs font-medium text-emerald-600">{d} vs last month</p>
              </div>
            ))}
            <div className="rounded-xl border border-slate-100 p-4 sm:col-span-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Monthly revenue</span>
                <span>Last 12 months</span>
              </div>
              <div className="mt-4 flex h-28 items-end gap-2">
                {bars.map((h, i) => (
                  <div key={i} className="flex-1 rounded-t-md bg-gradient-to-t from-emerald-500 to-emerald-300" style={{ height: `${h}%`, opacity: 0.55 + i * 0.04 }} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
