"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { PricingTable } from "@/components/PricingTable";
import { Logo } from "@/components/ui";
import { useAuth } from "@/lib/auth";

// Everything on this page is placeholder marketing copy. Replace it with your product's story.

const FEATURES = [
  ["Pay your way", "Monthly or yearly, in naira through Paystack or in dollars through Flutterwave. Customers pay the way they already do."],
  ["Renewals that collect themselves", "Saved cards are charged on the renewal date. If a card fails, we try again on days 1, 3, 5 and 7 and email your customer."],
  ["Built for teams", "Invite staff as owners, admins or members. Everyone sees what they need and nothing they shouldn't."],
  ["Every change on record", "A permanent activity log shows who changed what and when, across billing and your team."],
];

export default function Home() {
  const router = useRouter();
  const { user } = useAuth();
  const name = process.env.NEXT_PUBLIC_APP_NAME || "KVL SaaS";
  return (
    <main className="bg-canvas text-ink">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-6">
        <Logo />
        <nav className="flex items-center gap-1 text-sm font-medium sm:gap-7">
          <a href="#features" className="hidden hover:text-brand-600 sm:block">Features</a>
          <a href="#pricing" className="hidden hover:text-brand-600 sm:block">Pricing</a>
          {user ? (
            <Link href="/dashboard" className="rounded-md border border-ink bg-ink px-4 py-2 font-semibold text-paper hover:bg-stone-800">
              Go to dashboard
            </Link>
          ) : (
            <>
              <Link href="/login" className="px-2 hover:text-brand-600">Sign in</Link>
              <Link href="/register" className="rounded-md border border-ink bg-ink px-4 py-2 font-semibold text-paper hover:bg-stone-800">
                Start free trial
              </Link>
            </>
          )}
        </nav>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-14 px-5 pb-24 pt-10 lg:grid-cols-[1.15fr_1fr] lg:pt-16">
        <div>
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
            <span className="h-px w-8 bg-brand-600" /> Subscriptions for African businesses
          </p>
          <h1 className="mt-6 text-5xl font-semibold leading-[1.02] sm:text-7xl">
            Run your business on one <em className="font-medium text-brand-600">simple</em> tool.
          </h1>
          <p className="mt-7 max-w-xl text-lg leading-relaxed text-stone-600">
            Replace this with your product&apos;s promise. Pay monthly or yearly in naira or dollars with Paystack or Flutterwave.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-5">
            <Link
              href={user ? "/dashboard" : "/register"}
              className="rounded-md border border-ink bg-brand-500 px-6 py-3.5 font-semibold text-white shadow-hard transition hover:-translate-y-0.5 hover:bg-brand-600"
            >
              {user ? "Go to your dashboard" : "Start your 14-day free trial"}
            </Link>
            <a href="#pricing" className="font-semibold underline decoration-brand-400 decoration-2 underline-offset-4 hover:text-brand-700">
              See pricing
            </a>
          </div>
          {!user && <p className="mt-5 text-sm text-stone-500">No card needed. Cancel anytime.</p>}
        </div>
        <ReceiptStack />
      </section>

      <div className="bg-adire h-3" />

      <section id="features" className="mx-auto max-w-6xl px-5 py-24">
        <div className="grid gap-12 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">Why teams switch</p>
            <h2 className="mt-4 text-4xl font-semibold leading-tight sm:text-5xl">
              Everything you need to <em className="font-medium text-brand-600">get paid</em>, nothing you don&apos;t.
            </h2>
            <p className="mt-5 text-stone-600">Describe what your product does here. These points are a starting place.</p>
          </div>
          <ol className="divide-y divide-ink/15 border-y border-ink/15">
            {FEATURES.map(([title, body], i) => (
              <li key={title} className="grid grid-cols-[4rem_1fr] gap-4 py-7">
                <span className="font-display text-4xl font-light italic text-brand-500">0{i + 1}</span>
                <div>
                  <h3 className="text-xl font-semibold">{title}</h3>
                  <p className="mt-2 leading-relaxed text-stone-600">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="pricing" className="border-y border-ink/15 bg-card px-5 py-24">
        <div className="mx-auto max-w-5xl">
          <div className="mx-auto mb-14 max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">Pricing</p>
            <h2 className="mt-4 text-4xl font-semibold sm:text-5xl">Plans that grow with you</h2>
            <p className="mt-4 text-stone-600">Every plan starts with a 14-day free trial.</p>
          </div>
          <PricingTable
            onChoose={() => router.push(user ? "/settings/billing" : "/register")}
            actionLabel={() => (user ? "Choose this plan" : "Start free trial")}
          />
        </div>
      </section>

      <section className="px-5 py-24">
        <div className="bg-adire mx-auto grid max-w-6xl items-center gap-8 rounded-lg border border-ink px-8 py-14 text-paper shadow-hard sm:px-14 lg:grid-cols-[1.5fr_1fr]">
          <h2 className="text-4xl font-semibold leading-tight sm:text-5xl">
            Ready when you are. <em className="font-medium text-brand-300">Start today.</em>
          </h2>
          <div className="lg:text-right">
            <p className="text-paper/75">Set up in under a minute and try every feature free for 14 days.</p>
            <Link href={user ? "/dashboard" : "/register"} className="mt-6 inline-block rounded-md border border-ink bg-brand-400 px-6 py-3.5 font-semibold text-ink shadow-hard-sm hover:bg-brand-300">
              {user ? "Go to your dashboard" : "Start your free trial"}
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-ink/15">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-stone-600 sm:flex-row">
          <Logo />
          <nav className="flex gap-6">
            <a href="#features" className="hover:text-ink">Features</a>
            <a href="#pricing" className="hover:text-ink">Pricing</a>
            <Link href="/login" className="hover:text-ink">Sign in</Link>
          </nav>
          <p>© {new Date().getFullYear()} {name}</p>
        </div>
      </footer>
    </main>
  );
}

/** Illustration of what the product does: a paid receipt over a recovered renewal. Replace with your own. */
function ReceiptStack() {
  return (
    <div className="relative mx-auto w-full max-w-md py-6">
      <div className="absolute -right-2 top-0 w-64 rotate-6 rounded-lg border border-ink bg-indigo-soft p-5 shadow-hard">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-ink/70">Renewal retry</p>
        <ul className="mt-3 space-y-2 text-sm">
          {[["Day 1", "Insufficient funds", false], ["Day 3", "Paid · ₦25,000", true]].map(([d, t, ok]) => (
            <li key={d as string} className="flex items-center justify-between gap-3">
              <span className="font-semibold text-indigo-ink">{d}</span>
              <span className={ok ? "font-semibold text-green-800" : "text-stone-500 line-through"}>{t}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="receipt relative mt-24 -rotate-2 border-x border-t border-ink bg-white px-7 pb-10 pt-7 shadow-[8px_8px_0_0_rgba(27,24,20,0.12)]">
        <div className="flex items-start justify-between">
          <div>
            <p className="font-display text-2xl font-semibold">Receipt</p>
            <p className="text-xs text-stone-500">Ada&apos;s Bakery · 28 Dec</p>
          </div>
          <span className="rotate-[-8deg] rounded-sm border-2 border-indigo-ink px-2 py-0.5 font-display text-lg font-bold uppercase tracking-widest text-indigo-ink">
            Paid
          </span>
        </div>
        <dl className="mt-6 space-y-2.5 border-t border-dashed border-stone-300 pt-5 font-mono text-[13px]">
          {[
            ["Growth plan, monthly", "₦25,000.00"],
            ["Paystack · Visa •• 4081", ""],
            ["Next renewal", "28 Jan"],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="text-stone-600">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 flex justify-between border-t border-dashed border-stone-300 pt-4 font-mono text-sm font-bold">
          <span>Total</span>
          <span>₦25,000.00</span>
        </div>
      </div>
    </div>
  );
}
