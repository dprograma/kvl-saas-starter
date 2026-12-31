# KVL SaaS Starter

A production-ready starting point for subscription software sold to African businesses:
Django REST API + Next.js, with Paystack, Flutterwave and Stripe billing that renews, retries and reminds on its own.

## What's inside

- **Auth:** email + password, Google sign-in, JWT with refresh rotation and logout, email verification, password reset.
- **Organisations:** each customer is an organisation with owner, admin and member roles, email invitations, and safe ownership rules.
- **Billing:**
  - Plans with prices per currency and interval (monthly / yearly), free trial on sign-up.
  - Hosted checkout on Paystack, Flutterwave or Stripe. Staff choose in the console which gateway takes **local** payments (NGN by default) and which takes **international** ones, or both, with a priority order. No redeploy needed.
  - Renewals charged by the app on saved cards, so you control retries (default: 1, 3, 5, 7 days), reminder emails, and grace periods. Paystack's own subscriptions don't retry failed charges.
  - Plan changes at next renewal, cancel at period end, resume, pay-now after a failed charge, card update with an instant refund.
  - Signed, de-duplicated webhooks; card tokens encrypted at rest; amount checks on every payment.
  - `HasActiveSubscription` and `requires_feature("api")` permissions to gate your own features.
  - **Reconciliation every 30 minutes:** pending payments (lost webhooks, closed tabs, server downtime) and recently failed ones are re-checked with Paystack/Flutterwave and moved to their final status. Late successes are applied, or refunded automatically if the period was already paid. Every run and correction is stored and shown in the staff console.
  - **No double payments:** one open payment per organisation (a second click on the same plan gets the same checkout link; a new checkout is refused while a renewal charge is still processing), a gateway transaction can only be recorded once (database constraint), and a payment for a period that was already paid is refunded in full automatically. Billing buttons lock while a request is in flight.
  - **Idempotency with Redis:** `Idempotency-Key` on checkout, pay-now, card update, plan change, cancel and resume (the frontend sends one automatically), and Redis locks so the redirect, a webhook and the reconciler never confirm the same payment at the same time. Postgres row locks and unique constraints stay the final guarantee, so payments still work if Redis is down.
- **Audit log:** append-only record of payments, subscription changes, team and invitation changes, sign-ins and failed sign-ins, with who did it (user, webhook, or the automatic payment check), IP, and before/after values. Owners and admins see their organisation's under Settings → Activity; staff see everything in the staff console.
- **Frontend (Next.js 15, Tailwind):** landing page with live pricing, sign in / sign up with Google, email verification, password reset, invitations, dashboard with trial and failed-payment banners, team management, billing (checkout, plan change, cancel/resume, pay now, card update, payment history), activity log, profile.
- **Staff console (`/admin`, built in Next.js, no Django admin):** overview with MRR, 30-day revenue, trials and payments needing attention; organisations, users, subscriptions, payments, reconciliation runs, webhooks, plans and prices, payment gateways, and the full audit log, with search, filters and paging. Staff can charge a saved card now, extend a trial or add free days, cancel, resume or end a subscription, change a plan, re-check a payment with the gateway, resolve flagged payments, replay a webhook, run reconciliation, edit plans and prices, deactivate users and send password resets. Refunds and granting staff access are superuser-only. Every staff action needs a reason where it matters and is written to the audit log.
- **Ops:** Docker Compose (Postgres, Redis, API, Celery worker and beat).

## Quick start

```bash
cp .env.example .env        # add your Paystack / Flutterwave test keys
docker compose up --build
docker compose exec api python manage.py createsuperuser
```

App at http://localhost:3000, API at http://localhost:8000/api/, staff console at http://localhost:3000/admin.

Create your staff account with `docker compose exec api python manage.py createsuperuser`, then sign in normally; a **Staff console** button appears in the header. Django's built-in admin is off; set `DJANGO_ADMIN_ENABLED=1` if you also want it at `/django-admin/`.

Point your gateway webhooks at:
- Paystack: `https://your-domain/api/billing/webhooks/paystack/`
- Flutterwave: `https://your-domain/api/billing/webhooks/flutterwave/` (set the same secret hash as `FLUTTERWAVE_WEBHOOK_HASH`)
- Stripe (optional): `https://your-domain/api/billing/webhooks/stripe/` with events `checkout.session.completed`, `payment_intent.succeeded` and `payment_intent.payment_failed` (put the signing secret in `STRIPE_WEBHOOK_SECRET`)

## Deploying

See [docs/DEPLOY.md](docs/DEPLOY.md): one Ubuntu server (Oracle Cloud free tier works), automatic HTTPS with Caddy, and a GitHub Actions workflow that injects secrets from GitHub Environments.

## Local development without Docker

```bash
# API
cd backend && python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
DJANGO_DEBUG=1 python manage.py migrate && DJANGO_DEBUG=1 python manage.py seed_plans
DJANGO_DEBUG=1 python manage.py runserver

# Web (new terminal)
cd frontend && cp .env.example .env.local && npm install && npm run dev
```

## Running tests

```bash
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
pytest
```

## Payment gateways

Staff console → **Payment gateways** shows every installed gateway. A superuser can:

- switch a gateway on or off for new payments
- set what it handles: **local** (payments in `BILLING_LOCAL_CURRENCY`, NGN by default), **international** (every other currency) or **both**
- set its priority: when two gateways can take a payment, the lower number wins

A checkout goes to the first enabled gateway whose scope covers the payment, that supports the currency and whose keys are set. If none can, prices in that currency are hidden from the pricing page. Renewals always stay on the gateway that holds the customer's saved card (card tokens can't move between providers), so switching a gateway off only affects new checkouts and card updates. API keys stay in the environment, never in the database.

Out of the box, Paystack takes local payments and Flutterwave takes international ones.

### Stripe

Stripe is included but starts switched off. It takes USD, EUR, GBP, CAD, AUD and ZAR, through Stripe Checkout, and saves the card so this app can charge renewals itself (Stripe Billing isn't used). Stripe doesn't onboard businesses registered in Nigeria, so you need a Stripe account in a supported country, for example a US company through Stripe Atlas. Add `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, set up the webhook above, deploy, then switch Stripe on in the console and give it international scope.

### Adding a gateway

1. Write an adapter in `backend/apps/billing/gateways/` that subclasses `BaseGateway` (see `paystack.py`). Set `name`, `label`, `currencies` and `required_settings`, and implement `initialize`, `verify`, `charge_saved`, `refund`, `verify_webhook` and `parse_webhook`.
2. Register it in `GATEWAYS` in `gateways/__init__.py` and read its keys in `config/settings.py`.
3. Add the keys to your environment and point the provider's webhooks at `https://your-domain/api/billing/webhooks/<name>/`.
4. Deploy. The gateway appears in the console switched off; switch it on and choose its scope.

## Payment reconciliation

Celery beat runs `billing.reconcile_payments` every 30 minutes. You can also run it by hand:

```bash
docker compose exec api python manage.py reconcile_payments
```

| Payment found | What happens |
| --- | --- |
| Pending, gateway says paid | Marked successful and the subscription is activated or renewed |
| Pending, gateway says failed | Marked failed (renewals move to the retry schedule) |
| Pending, gateway has no record or checkout unfinished | Left pending until it expires (24 h for checkouts, 60 min for renewal charges), then marked failed |
| Failed, gateway now says paid | Applied, or refunded in full if another payment already covered the period (flagged `needs_review` if the refund fails) |
| Card check whose refund failed | Refund retried |
| Gateway unreachable or rejects our key | Nothing changes; logged as an error on the run |

Results are in the staff console under **Reconciliation**, and payments needing a person are under **Payments → Needs review**. Tune it with the `BILLING_RECONCILE_*`, `BILLING_CHECKOUT_EXPIRY_HOURS` and `BILLING_RENEWAL_PENDING_MINUTES` settings.

## API overview

| Area | Endpoints |
| --- | --- |
| Auth | `POST /api/auth/register/`, `login/`, `google/`, `refresh/`, `logout/`, `verify-email/`, `password/reset/`, `password/reset/confirm/`, `password/change/`; `GET/PATCH /api/auth/me/` |
| Organisations | `GET/POST /api/orgs/`; `/api/orgs/{id}/`, `members/`, `invitations/`, `leave/`, `audit-logs/?action=payment.`; `/api/orgs/invitations/{token}/accept/` |
| Billing | `GET /api/billing/plans/`; `/api/billing/{org}/subscription/`, `checkout/`, `verify/`, `change-plan/`, `cancel/`, `resume/`, `pay-now/`, `update-card/`, `payments/` |

## Licence

Commercial software by KVL Systems and Solutions Limited. See [LICENSE](LICENSE): a Personal licence covers one end product, a Commercial licence covers unlimited end products. Reselling or redistributing the source code is not allowed.
