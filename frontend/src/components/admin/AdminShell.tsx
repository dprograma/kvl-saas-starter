"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";

const NAV = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/organizations", label: "Organisations" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/subscriptions", label: "Subscriptions" },
  { href: "/admin/payments", label: "Payments" },
  { href: "/admin/reconciliation", label: "Reconciliation" },
  { href: "/admin/webhooks", label: "Webhooks" },
  { href: "/admin/plans", label: "Plans & prices" },
  { href: "/admin/gateways", label: "Payment gateways" },
  { href: "/admin/audit", label: "Audit log" },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, loading, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [loading, user, router, pathname]);

  useEffect(() => setOpen(false), [pathname]);

  if (loading || !user) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading…</div>;
  }
  if (!user.is_staff) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 text-center">
        <h1 className="text-xl font-semibold">Staff only</h1>
        <p className="text-sm text-slate-500">This area is for the people who run the platform.</p>
        <Link href="/dashboard" className="text-sm text-brand-700">
          Back to your dashboard
        </Link>
      </div>
    );
  }

  const active = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname.startsWith(href));

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <aside className={`${open ? "block" : "hidden"} border-b border-slate-800 bg-slate-900 text-slate-300 lg:block lg:min-h-screen lg:w-60 lg:shrink-0 lg:border-b-0`}>
        <div className="hidden px-5 py-5 lg:block">
          <div className="text-sm font-semibold text-white">{process.env.NEXT_PUBLIC_APP_NAME || "KVL SaaS"}</div>
          <div className="text-xs text-slate-400">Staff console</div>
        </div>
        <nav className="flex flex-col gap-0.5 px-3 pb-4 lg:pb-0">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={`rounded-lg px-3 py-2 text-sm ${active(n.href) ? "bg-slate-800 font-medium text-white" : "hover:bg-slate-800 hover:text-white"}`}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="mt-6 space-y-2 border-t border-slate-800 px-6 py-4 text-xs">
          <div className="truncate text-slate-400">{user.email}</div>
          <div className="flex gap-3">
            <Link href="/dashboard" className="hover:text-white">
              App
            </Link>
            <button
              onClick={async () => {
                await signOut();
                router.replace("/login");
              }}
              className="hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <span className="text-sm font-semibold">Staff console</span>
          <button onClick={() => setOpen((v) => !v)} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
            Menu
          </button>
        </div>
        <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
