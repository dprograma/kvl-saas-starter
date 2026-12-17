export type User = {
  id: number;
  email: string;
  full_name: string;
  phone: string;
  email_verified: boolean;
  is_staff?: boolean;
  is_superuser?: boolean;
};
export type Role = "owner" | "admin" | "member";
export type Organization = { id: string; name: string; slug: string; billing_email: string; role: Role };
export type Member = { id: number; user_id: number; email: string; full_name: string; role: Role; created_at: string };
export type Invitation = { id: number; email: string; role: Role; created_at: string; expires_at: string };
export type Price = { id: number; currency: string; interval: "month" | "year"; amount: number };
export type Plan = { code: string; name: string; description: string; features: string[]; limits: Record<string, unknown>; prices: Price[] };
export type Subscription = {
  status: "trialing" | "active" | "past_due" | "cancelled" | "expired";
  plan: { code: string; name: string; limits: Record<string, unknown> };
  price: Price;
  pending_plan: { code: string; name: string } | null;
  pending_price: Price | null;
  gateway: string;
  current_period_start: string;
  current_period_end: string;
  cancel_at_period_end: boolean;
  card_last4: string;
  card_brand: string;
  card_exp: string;
  has_payment_method: boolean;
  retry_count: number;
  next_retry_at: string | null;
  is_usable: boolean;
};
export type Payment = {
  id: string;
  reference: string;
  purpose: string;
  state: string;
  amount: number;
  currency: string;
  plan_name: string;
  interval: string;
  failure_reason: string;
  created_at: string;
  paid_at: string | null;
};
export type AuthResponse = { user: User; access: string; refresh: string; organization_id?: string };

export type AuditEntry = {
  id: number;
  created_at: string;
  actor_label: string;
  action: string;
  target_type: string;
  target_id: string;
  message: string;
  changes: Record<string, [unknown, unknown]>;
  metadata: Record<string, unknown>;
};
