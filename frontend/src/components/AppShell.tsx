"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { Logo } from "@/components/ui";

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
    return (
      <div className="bg-canvas flex min-h-screen items-center justify-center">
        <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
      </div>
    );
  }

  const initials = (user.full_name || user.email)
    .split(/[\s@]+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

  return (
    <div className="bg-canvas min-h-screen">
      <header className="sticky top-0 z-20 border-b border-ink bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-8">
            <Logo href="/dashboard" />
            <nav className="hidden gap-1 text-sm sm:flex">
              {nav.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`relative px-3 py-1.5 font-medium transition ${
                    pathname.startsWith(n.href)
                      ? "text-ink after:absolute after:inset-x-3 after:-bottom-[13px] after:h-[3px] after:bg-brand-500"
                      : "text-stone-500 hover:text-ink"
                  }`}
                >
                  {n.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm">
            {user.is_staff && (
              <Link href="/admin" className="rounded-md border border-ink bg-ink px-2.5 py-1.5 text-xs font-semibold text-paper hover:bg-stone-800">
                Staff console
              </Link>
            )}
            {orgs.length > 1 ? (
              <select
                value={org?.id}
                onChange={(e) => setOrgId(e.target.value)}
                className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 shadow-sm"
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="hidden font-medium text-stone-700 md:inline">{org?.name}</span>
            )}
            <span className="grid h-8 w-8 place-items-center rounded-full border border-ink bg-brand-400 text-xs font-bold text-ink" title={user.email}>
              {initials}
            </span>
            <button
              onClick={async () => {
                await signOut();
                router.replace("/login");
              }}
              className="text-stone-500 hover:text-stone-900"
            >
              Sign out
            </button>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-4 pb-2 text-sm sm:hidden">
          {nav.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={`whitespace-nowrap rounded-lg px-3 py-1 ${pathname.startsWith(n.href) ? "bg-ink text-paper" : "text-stone-600"}`}
            >
              {n.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-10">{children}</main>
    </div>
  );
}
