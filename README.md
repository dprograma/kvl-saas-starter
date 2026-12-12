# KVL SaaS Starter

A production-ready starting point for subscription software sold to African businesses:
Django REST API + Next.js, with Paystack and Flutterwave billing that renews, retries and reminds on its own.

> Work in progress: the backend is done and tested; the Next.js frontend is next.

## What's inside (backend)

- **Auth:** email + password, Google sign-in, JWT with refresh rotation and logout, email verification, password reset.
- **Organisations:** each customer is an organisation with owner, admin and member roles, email invitations, and safe ownership rules.
- **Billing:**
  - Plans with prices per currency and interval (monthly / yearly), free trial on sign-up.
  - Hosted checkout on Paystack (NGN, GHS) or Flutterwave (USD and others), chosen by currency.
  - Renewals charged by the app on saved cards, so you control retries (default: 1, 3, 5, 7 days), reminder emails, and grace periods. Paystack's own subscriptions don't retry failed charges.
  - Plan changes at next renewal, cancel at period end, resume, pay-now after a failed charge, card update with an instant refund.
  - Signed, de-duplicated webhooks; card tokens encrypted at rest; amount checks on every payment.
  - `HasActiveSubscription` and `requires_feature("api")` permissions to gate your own features.
- **Ops:** Docker Compose (Postgres, Redis, API, Celery worker and beat), Django admin for plans, subscriptions and payments.

## Quick start

```bash
cp .env.example .env        # add your Paystack / Flutterwave test keys
docker compose up --build
docker compose exec api python manage.py createsuperuser
```

API at http://localhost:8000/api/, admin at http://localhost:8000/admin/.

Point your gateway webhooks at:
- Paystack: `https://your-domain/api/billing/webhooks/paystack/`
- Flutterwave: `https://your-domain/api/billing/webhooks/flutterwave/` (set the same secret hash as `FLUTTERWAVE_WEBHOOK_HASH`)

## Running tests

```bash
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
pytest
```

## API overview

| Area | Endpoints |
| --- | --- |
| Auth | `POST /api/auth/register/`, `login/`, `google/`, `refresh/`, `logout/`, `verify-email/`, `password/reset/`, `password/reset/confirm/`, `password/change/`; `GET/PATCH /api/auth/me/` |
| Organisations | `GET/POST /api/orgs/`; `/api/orgs/{id}/`, `members/`, `invitations/`, `leave/`; `/api/orgs/invitations/{token}/accept/` |
| Billing | `GET /api/billing/plans/`; `/api/billing/{org}/subscription/`, `checkout/`, `verify/`, `change-plan/`, `cancel/`, `resume/`, `pay-now/`, `update-card/`, `payments/` |
