"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api";
import { query, staff, type Paged } from "@/lib/admin";

const TONES: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  confirmed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  late_success: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  trialing: "bg-sky-50 text-sky-700 ring-sky-200",
  pending: "bg-amber-50 text-amber-700 ring-amber-200",
  past_due: "bg-amber-50 text-amber-800 ring-amber-200",
  flagged: "bg-amber-50 text-amber-800 ring-amber-200",
  failed: "bg-red-50 text-red-700 ring-red-200",
  error: "bg-red-50 text-red-700 ring-red-200",
  expired: "bg-slate-100 text-slate-600 ring-slate-200",
  cancelled: "bg-slate-100 text-slate-600 ring-slate-200",
  refunded: "bg-violet-50 text-violet-700 ring-violet-200",
};

export function Badge({ value, label }: { value: string | null | undefined; label?: string }) {
  if (!value) return <span className="text-slate-400">—</span>;
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[value] ?? "bg-slate-100 text-slate-700 ring-slate-200"}`}>
      {label ?? value.replace(/_/g, " ")}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
          {actions}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, href, tone }: { label: string; value: ReactNode; hint?: ReactNode; href?: string; tone?: "warn" }) {
  const body = (
    <div className={`rounded-xl border bg-white p-4 shadow-sm ${tone === "warn" ? "border-amber-300" : "border-slate-200"} ${href ? "hover:border-slate-400" : ""}`}>
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-slate-900">{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function Notice({ kind = "error", children }: { kind?: "error" | "success"; children: ReactNode }) {
  const cls = kind === "error" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700";
  return <div className={`rounded-lg border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

export type Column<T> = { label: string; render: (row: T) => ReactNode; className?: string };

export function Table<T>({ rows, columns, rowHref, empty = "Nothing here." }: {
  rows: T[];
  columns: Column<T>[];
  rowHref?: (row: T) => string;
  empty?: string;
}) {
  const router = useRouter();
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            {columns.map((c) => (
              <th key={c.label} className={`px-3 py-2 font-medium ${c.className ?? ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row, i) => (
            <tr key={i} className={rowHref ? "cursor-pointer hover:bg-slate-50" : ""} onClick={rowHref ? () => router.push(rowHref(row)) : undefined}>
              {columns.map((c) => (
                <td key={c.label} className={`px-3 py-2 align-top ${c.className ?? ""}`}>
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Filters({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

export function SearchBox({ value, onChange, placeholder = "Search…" }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [text, setText] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  return (
    <input
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        if (timer.current) clearTimeout(timer.current);
        const v = e.target.value;
        timer.current = setTimeout(() => onChange(v), 300);
      }}
      className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
    />
  );
}

export function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

export function Pager({ page, count, pageSize = 25, onPage }: { page: number; count: number; pageSize?: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-slate-500">
      <span>{count.toLocaleString()} total</span>
      <div className="flex items-center gap-2">
        <button disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded-md border border-slate-300 px-2 py-1 disabled:opacity-40">
          Previous
        </button>
        <span>
          Page {page} of {pages}
        </span>
        <button disabled={page >= pages} onClick={() => onPage(page + 1)} className="rounded-md border border-slate-300 px-2 py-1 disabled:opacity-40">
          Next
        </button>
      </div>
    </div>
  );
}

/** Load a paged staff list; refetches when the filters change. */
export function usePagedList<T>(path: string, filters: Record<string, string>) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<T> | null>(null);
  const [error, setError] = useState("");
  const key = JSON.stringify(filters);

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await staff<Paged<T>>(`${path}${query({ ...JSON.parse(key), page })}`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load this list.");
    }
  }, [path, key, page]);

  useEffect(() => {
    setPage(1);
  }, [key]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, page, setPage, reload: load };
}

/** One staff action at a time, with a synchronous guard against double clicks. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const inFlight = useRef(false);

  const run = useCallback(async (key: string, fn: () => Promise<unknown>, success?: string) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(key);
    setError("");
    setMessage("");
    try {
      await fn();
      if (success) setMessage(success);
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? Object.values(e.body.fields ?? {}).flat()[0] ?? e.message : "Something went wrong.");
      return false;
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }, []);

  return { busy, error, message, run };
}

export function ActionButton({ children, onClick, busy, disabled, tone = "default" }: {
  children: ReactNode;
  onClick: () => void;
  busy?: boolean;
  disabled?: boolean;
  tone?: "default" | "primary" | "danger";
}) {
  const styles = {
    default: "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50",
    primary: "bg-slate-900 text-white hover:bg-slate-700",
    danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
  }[tone];
  return (
    <button onClick={onClick} disabled={disabled || busy} className={`rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${styles}`}>
      {busy ? "Working…" : children}
    </button>
  );
}

export function KeyValues({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-slate-500">{k}</dt>
          <dd className="mt-0.5 break-words font-medium text-slate-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Json({ value }: { value: unknown }) {
  return <pre className="max-h-96 overflow-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-100">{JSON.stringify(value, null, 2)}</pre>;
}

export function ActivityList({ rows }: { rows: { id: number; created_at: string; actor_label: string; action: string; message: string }[] }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">No activity yet.</p>;
  return (
    <ul className="divide-y divide-slate-100 text-sm">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap gap-x-4 gap-y-1 py-2">
          <span className="w-36 shrink-0 text-slate-500">{new Date(r.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
          <span className="font-mono text-xs leading-5 text-slate-700">{r.action}</span>
          <span className="flex-1 text-slate-600">{r.message}</span>
          <span className="text-slate-500">{r.actor_label}</span>
        </li>
      ))}
    </ul>
  );
}
