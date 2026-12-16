# KVL SaaS Starter

A production-ready starting point for subscription software sold to African businesses:
Django REST API + Next.js, with Paystack and Flutterwave billing that renews, retries and reminds on its own.

## What's inside

- **Auth:** email + password, Google sign-in, JWT with refresh rotation and logout, email verification, password reset.
- **Organisations:** each customer is an organisation with owner, admin and member roles, email invitations, and safe ownership rules.
- **Billing:**
  - Plans with prices per currency and interval (monthly / yearly), free trial on sign-up.
  - Hosted checkout on Paystack (NGN, GHS) or Flutterwave (USD and others), chosen by currency.
  - Renewals charged by the app on saved cards, so you control retries (default: 1, 3, 5, 7 days), reminder emails, and grace periods. Paystack's own subscriptions don't retry failed charges.
  - Plan changes at next renewal, cancel at period end, resume, pay-now after a failed charge, card update with an instant refund.
  - Signed, de-duplicated webhooks; card tokens encrypted at rest; amount checks on every payment.
  - `HasActiveSubscription` and `requires_feature("api")` permissions to gate your own features.
- **Frontend (Next.js 15, Tailwind):** landing page with live pricing, sign in / sign up with Google, email verification, password reset, invitations, dashboard with trial and failed-payment banners, team management, billing (checkout, plan change, cancel/resume, pay now, card update, payment history), profile.
- **Ops:** Docker Compose (Postgres, Redis, API, Celery worker and beat), Django admin for plans, subscriptions and payments.

## Quick start

```bash
cp .env.example .env        # add your Paystack / Flutterwave test keys
docker compose up --build
docker compose exec api python manage.py createsuperuser
```

App at http://localhost:3000, API at http://localhost:8000/api/, admin at http://localhost:8000/admin/.

Point your gateway webhooks at:
- Paystack: `https://your-domain/api/billing/webhooks/paystack/`
- Flutterwave: `https://your-domain/api/billing/webhooks/flutterwave/` (set the same secret hash as `FLUTTERWAVE_WEBHOOK_HASH`)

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

## API overview

| Area | Endpoints |
| --- | --- |
| Auth | `POST /api/auth/register/`, `login/`, `google/`, `refresh/`, `logout/`, `verify-email/`, `password/reset/`, `password/reset/confirm/`, `password/change/`; `GET/PATCH /api/auth/me/` |
| Organisations | `GET/POST /api/orgs/`; `/api/orgs/{id}/`, `members/`, `invitations/`, `leave/`; `/api/orgs/invitations/{token}/accept/` |
| Billing | `GET /api/billing/plans/`; `/api/billing/{org}/subscription/`, `checkout/`, `verify/`, `change-plan/`, `cancel/`, `resume/`, `pay-now/`, `update-card/`, `payments/` |

## Licence

Commercial software by KVL Systems and Solutions Limited. See [LICENSE](LICENSE): a Personal licence covers one end product, a Commercial licence covers unlimited end products. Reselling or redistributing the source code is not allowed.
