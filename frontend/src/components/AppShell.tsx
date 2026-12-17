"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth";

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/settings/team", label: "Team" },
  { href: "/settings/billing", label: "Billing" },
  { href: "/settings/activity", label: "Activity", adminOnly: true },
  { href: "/settings/profile", label: "Profile" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, orgs, org, loading, setOrgId, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [loading, user, router, pathname]);

  const isAdmin = org?.role === "owner" || org?.role === "admin";
  const nav = NAV.filter((n) => !("adminOnly" in n) || isAdmin);

  if (loading || !user) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading…</div>;
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-6">
            <Link href="/dashboard" className="font-bold text-emerald-700">
              {process.env.NEXT_PUBLIC_APP_NAME || "KVL SaaS"}
            </Link>
            <nav className="hidden gap-4 text-sm sm:flex">
              {nav.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className={pathname.startsWith(n.href) ? "font-medium text-slate-900" : "text-slate-500 hover:text-slate-800"}
                >
                  {n.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm">
            {user.is_staff && (
              <Link href="/admin" className="rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white">
                Staff console
              </Link>
            )}
            {orgs.length > 1 ? (
              <select
                value={org?.id}
                onChange={(e) => setOrgId(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-1"
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-slate-600">{org?.name}</span>
            )}
            <button
              onClick={async () => {
                await signOut();
                router.replace("/login");
              }}
              className="text-slate-500 hover:text-slate-800"
            >
              Sign out
            </button>
          </div>
        </div>
        <nav className="flex gap-4 overflow-x-auto px-4 pb-2 text-sm sm:hidden">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className="text-slate-600">
              {n.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">{children}</main>
    </div>
  );
}
