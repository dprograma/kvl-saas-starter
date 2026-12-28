"use client";

import Link from "next/link";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "KVL SaaS";

export function Logo({ dark = false, href = "/" }: { dark?: boolean; href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5">
      <span
        className={`grid h-8 w-8 place-items-center rounded-md font-display text-lg font-semibold italic ${
          dark ? "bg-brand-400 text-ink" : "bg-ink text-paper"
        }`}
      >
        {APP_NAME.charAt(0)}
      </span>
      <span className={`font-display text-lg font-semibold tracking-tight ${dark ? "text-paper" : "text-ink"}`}>{APP_NAME}</span>
    </Link>
  );
}

export function Button({
  variant = "primary",
  loading,
  className = "",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger"; loading?: boolean }) {
  const styles = {
    primary: "border border-ink bg-brand-500 text-white shadow-hard-sm hover:-translate-y-px hover:bg-brand-600 active:translate-y-0 active:shadow-none",
    secondary: "border border-ink bg-card text-ink shadow-hard-sm hover:-translate-y-px hover:bg-paper active:translate-y-0 active:shadow-none",
    danger: "border border-red-300 bg-card text-red-700 hover:bg-red-50",
  }[variant];
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-md px-4 py-2.5 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-paper disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 ${styles} ${className}`}
    >
      {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {loading ? "Please wait…" : children}
    </button>
  );
}

export const inputClass =
  "w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm text-ink outline-none transition placeholder:text-stone-400 focus:border-ink focus:ring-4 focus:ring-brand-100";

export function Field({ label, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-stone-700">{label}</span>
      <input {...props} className={inputClass} />
      {error && <span className="text-xs text-red-700">{error}</span>}
    </label>
  );
}

export function Alert({ kind = "error", children }: { kind?: "error" | "success" | "info"; children: ReactNode }) {
  const styles = {
    error: "border-red-700 bg-red-50 text-red-900",
    success: "border-green-700 bg-green-50 text-green-900",
    info: "border-indigo-ink bg-indigo-soft text-indigo-ink",
  }[kind];
  return <div className={`rounded-md border-l-4 px-4 py-3 text-sm ${styles}`}>{children}</div>;
}

export function Card({ title, description, children, actions }: { title?: string; description?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-card p-6">
      {(title || actions) && (
        <div className="mb-5 flex items-start justify-between gap-4 border-b border-dashed border-line pb-4">
          <div>
            {title && <h2 className="text-lg font-semibold text-ink">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-stone-500">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink/10 pb-6">
      <div>
        <h1 className="text-3xl font-semibold text-ink sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-2 text-sm text-stone-600">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}

const BADGE = {
  green: "border-green-700/30 bg-green-50 text-green-800",
  red: "border-red-700/30 bg-red-50 text-red-800",
  amber: "border-amber-700/30 bg-amber-50 text-amber-900",
  blue: "border-indigo-ink/30 bg-indigo-soft text-indigo-ink",
  purple: "border-violet-700/30 bg-violet-50 text-violet-800",
  gray: "border-stone-400/40 bg-stone-100 text-stone-700",
};

export function Badge({ tone = "gray", children }: { tone?: keyof typeof BADGE; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${BADGE[tone]}`}>{children}</span>;
}

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <aside className="bg-adire relative hidden flex-col justify-between p-12 text-paper lg:flex">
        <Logo dark />
        <figure className="max-w-md">
          <blockquote className="font-display text-4xl font-medium leading-tight">
            &ldquo;We stopped chasing customers for payments. Renewals now <em className="text-brand-300">collect themselves</em>.&rdquo;
          </blockquote>
          <figcaption className="mt-6 text-sm text-paper/70">Replace this with a quote from one of your customers.</figcaption>
        </figure>
        <ul className="flex flex-wrap gap-2 text-xs font-medium">
          {["Paystack", "Flutterwave", "Naira and dollars", "14-day trial"].map((t) => (
            <li key={t} className="rounded-full border border-paper/25 px-3 py-1 text-paper/80">{t}</li>
          ))}
        </ul>
      </aside>
      <div className="bg-canvas flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm space-y-6">
          <div className="lg:hidden">
            <Logo />
          </div>
          <div className="rounded-lg border border-ink bg-card p-7 shadow-hard">
            <h1 className="text-3xl font-semibold text-ink">{title}</h1>
            {subtitle && <p className="mt-1.5 text-sm text-stone-600">{subtitle}</p>}
            <div className="mt-6">{children}</div>
          </div>
          {footer && <div className="text-center text-sm text-stone-600">{footer}</div>}
        </div>
      </div>
    </main>
  );
}
