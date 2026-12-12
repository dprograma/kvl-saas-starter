"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { PricingTable } from "@/components/PricingTable";

export default function Home() {
  const router = useRouter();
  const name = process.env.NEXT_PUBLIC_APP_NAME || "KVL SaaS";
  return (
    <main>
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
        <span className="font-bold text-emerald-700">{name}</span>
        <nav className="flex gap-4 text-sm">
          <Link href="/login" className="text-slate-600 hover:text-slate-900">Sign in</Link>
          <Link href="/register" className="rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white">Start free trial</Link>
        </nav>
      </header>
      <section className="mx-auto max-w-3xl px-4 py-20 text-center">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Run your business on one simple tool</h1>
        <p className="mt-4 text-lg text-slate-600">
          Replace this with your product&apos;s promise. Pay monthly or yearly in naira or dollars with Paystack or Flutterwave.
        </p>
        <Link href="/register" className="mt-8 inline-block rounded-lg bg-emerald-600 px-6 py-3 font-medium text-white">
          Start your 14-day free trial
        </Link>
      </section>
      <section id="pricing" className="bg-slate-50 px-4 py-16">
        <div className="mx-auto max-w-5xl">
          <h2 className="mb-8 text-center text-2xl font-bold">Pricing</h2>
          <PricingTable onChoose={() => router.push("/register")} actionLabel={() => "Start free trial"} />
        </div>
      </section>
      <footer className="py-8 text-center text-xs text-slate-500">© {new Date().getFullYear()} {name}</footer>
    </main>
  );
}
