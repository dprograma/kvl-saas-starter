// Types and helpers for the staff console (/admin). Talks to /api/staff/.
import { api } from "./api";

export type Paged<T> = { count: number; next: string | null; previous: string | null; results: T[] };
export type OrgRef = { id: string; name: string };

export type AdminOrg = {
  id: string;
  name: string;
  slug: string;
  billing_email: string;
  created_at: string;
  members: number;
  plan: string | null;
  status: string | null;
};

export type AdminUser = {
  id: number;
  email: string;
  full_name: string;
  phone: string;
  email_verified: boolean;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  date_joined: string;
  last_login: string | null;
  organizations: number;
};

export type AdminMembership = {
  id: number;
  user_id: number;
  email: string;
  full_name: string;
  organization_id: string;
  organization_name: string;
  role: string;
  created_at: string;
};

export type AdminSubscription = {
  id: number;
  organization: OrgRef;
  plan: string;
  price: { id: number; label: string; currency: string; amount: number; interval: string };
  pending_price: string | null;
  status: string;
  gateway: string;
  current_period_start: string;
  current_period_end: string;
  cancel_at_period_end: boolean;
  card_brand: string;
  card_last4: string;
  card_exp: string;
  has_payment_method: boolean;
  retry_count: number;
  next_retry_at: string | null;
  created_at: string;
};

export type AdminPayment = {
  id: string;
  reference: string;
  organization: OrgRef;
  plan: string;
  purpose: string;
  state: string;
  gateway: string;
  gateway_transaction_id: string;
  amount: number;
  currency: string;
  failure_reason: string;
  needs_review: boolean;
  review_note: string;
  reconcile_checks: number;
  last_checked_at: string | null;
  created_at: string;
  paid_at: string | null;
};

export type ReconItem = {
  id: number;
  run: number;
  payment_id: string;
  reference: string;
  organization: string;
  outcome: string;
  state_before: string;
  state_after: string;
  gateway_status: string;
  message: string;
  created_at: string;
};

export type AdminPaymentDetail = AdminPayment & {
  raw: unknown;
  checkout_url: string;
  reconciliation: ReconItem[];
  activity: AuditRow[];
};

export type ReconRun = {
  id: number;
  started_at: string;
  finished_at: string | null;
  triggered_by: string;
  checked: number;
  corrected: number;
  still_pending: number;
  flagged: number;
  errors: number;
};

export type WebhookRow = {
  id: number;
  gateway: string;
  event_id: string;
  event_type: string;
  reference: string;
  received_at: string;
  processed_at: string | null;
  error: string;
  payload?: unknown;
};

export type AuditRow = {
  id: number;
  created_at: string;
  actor_label: string;
  action: string;
  organization: OrgRef | null;
  target_type: string;
  target_id: string;
  message: string;
  changes: Record<string, [unknown, unknown]>;
  metadata: Record<string, unknown>;
  ip_address: string | null;
};

export type AdminPrice = { id: number; plan: number; currency: string; interval: string; amount: number; is_active: boolean; subscribers: number };
export type AdminPlan = {
  id: number;
  code: string;
  name: string;
  description: string;
  features: string[];
  limits: Record<string, unknown>;
  is_active: boolean;
  is_default_trial: boolean;
  sort_order: number;
  prices: AdminPrice[];
};

export type Overview = {
  organizations: number;
  users: number;
  new_organizations_30d: number;
  subscriptions: Record<string, number>;
  trials_ending_7d: number;
  mrr: Record<string, number>;
  revenue_30d: Record<string, number>;
  payments: { needs_review: number; pending_over_30m: number; failed_7d: number };
  last_reconciliation: ReconRun | null;
  recent_payments: AdminPayment[];
};

export function staff<T>(path: string, init?: Parameters<typeof api>[1]) {
  return api<T>(`/staff${path}`, init);
}

export function query(params: Record<string, string | number | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

export function when(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function money(minor: number, currency: string) {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100);
}

export type GatewayScope = "local" | "international" | "both";
export type AdminGateway = {
  name: string;
  label: string;
  installed: boolean;
  enabled: boolean;
  scope: GatewayScope;
  priority: number;
  currencies: string[];
  configured: boolean;
  missing_settings: string[];
  active_subscriptions: number;
  updated_at: string;
};
export type GatewayOverview = {
  local_currency: string;
  gateways: AdminGateway[];
  routing: { currency: string; scope: "local" | "international"; gateway: string | null }[];
  warnings?: string[];
};
