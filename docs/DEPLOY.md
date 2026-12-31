# Deploying to a server (Oracle Cloud free tier or any Ubuntu VPS)

The production stack runs on one machine with Docker Compose. Caddy handles HTTPS
certificates, Next.js serves the app, and `/api` and `/static` go to Django. `/admin` is the staff console in the Next.js app.
The OCI Always Free Ampere A1 allowance (2 OCPUs, 12 GB RAM) is enough for it.

## 1. Create the server (once)

1. In the OCI console, create a Compute instance: **Ubuntu 24.04**, shape **VM.Standard.A1.Flex**, 2 OCPU and 12 GB.
   Add your SSH public key when asked.
2. In the instance's **Virtual Cloud Network → Security List**, add ingress rules for TCP **80** and **443** from `0.0.0.0/0`.
3. Point your domain's DNS **A record** (e.g. `demo.yourdomain.com`) at the instance's public IP.
4. SSH in and run the setup script, which installs Docker, opens 80/443 in Ubuntu's own firewall and adds swap:

   ```bash
   scp scripts/server-setup.sh ubuntu@<server-ip>:~ && ssh ubuntu@<server-ip> 'bash server-setup.sh'
   ```

> Oracle can reclaim Always Free instances that stay under 20% CPU, network and memory use for 7 days.
> Upgrading the account to Pay As You Go (you still pay nothing within the free limits) avoids that.

## 2. Make a deploy key (once)

On your computer:

```bash
ssh-keygen -t ed25519 -f kvl_deploy -N ""          # creates kvl_deploy and kvl_deploy.pub
ssh-copy-id -i kvl_deploy.pub ubuntu@<server-ip>     # lets GitHub Actions log in
```

The private key (`kvl_deploy`) goes into GitHub as `DEPLOY_SSH_KEY`. Delete your local copy afterwards if you like.

## 3. Add settings in GitHub (once per environment)

Repository → **Settings → Environments → New environment** → `demo` (later also `production`, with yourself as a required reviewer).

**Secrets**

| Name | What it is |
| --- | --- |
| `DEPLOY_SSH_KEY` | Private deploy key from step 2 |
| `DJANGO_SECRET_KEY` | Long random string: `python -c "import secrets; print(secrets.token_urlsafe(50))"` |
| `POSTGRES_PASSWORD` | Long random string |
| `BILLING_TOKEN_KEY` | `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. **Never change it** and keep a copy in your password manager: it decrypts saved cards. |
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY` | Test keys for `demo`, live keys for `production` |
| `FLUTTERWAVE_SECRET_KEY`, `FLUTTERWAVE_PUBLIC_KEY` | Same |
| `FLUTTERWAVE_WEBHOOK_HASH` | Any random string; enter the same in the Flutterwave dashboard |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Optional. From the Stripe dashboard; the webhook secret starts with `whsec_` |
| `EMAIL_HOST_PASSWORD` | SMTP password (optional) |

**Variables** (not secret)

| Name | Example |
| --- | --- |
| `DEPLOY_HOST` | `129.153.10.20` (server IP) |
| `DEPLOY_USER` | `ubuntu` |
| `DOMAIN` | `demo.yourdomain.com` |
| `ACME_EMAIL` | Email for Let's Encrypt notices |
| `APP_NAME` | `KVL SaaS` |
| `GOOGLE_CLIENT_ID` | Optional |
| `BILLING_LOCAL_CURRENCY` | Optional, default `NGN`. Payments in this currency count as local in Staff console → Payment gateways |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `DEFAULT_FROM_EMAIL` | Optional SMTP settings |

## 4. Deploy

GitHub → **Actions → Deploy → Run workflow** → choose `demo`. The workflow:

1. writes `.env` from the environment's secrets (never committed, `chmod 600` on the server),
2. copies the code to `/opt/kvl` over SSH,
3. runs `docker compose -f docker-compose.prod.yml up -d --build`,
4. waits for `https://<DOMAIN>/api/health/` to answer.

The first build on an ARM server takes a few minutes. After it works, you can enable
automatic deploys on every merge to `main` by uncommenting the `push:` trigger in `.github/workflows/deploy.yml`.

## 5. After the first deploy

```bash
ssh ubuntu@<server-ip>
cd /opt/kvl && docker compose -f docker-compose.prod.yml exec api python manage.py createsuperuser
```

Sign in at `https://<your-domain>/login` with that account and open **Staff console** (or go to `/admin`).

Then set the webhook URLs in the gateway dashboards:

- Paystack → Settings → API Keys & Webhooks: `https://<DOMAIN>/api/billing/webhooks/paystack/`
- Flutterwave → Settings → Webhooks: `https://<DOMAIN>/api/billing/webhooks/flutterwave/` with your secret hash
- Stripe (optional) → Developers → Webhooks: `https://<DOMAIN>/api/billing/webhooks/stripe/`, events `checkout.session.completed`, `payment_intent.succeeded` and `payment_intent.payment_failed`. Then switch Stripe on in Staff console → Payment gateways.

Useful commands on the server:

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f api worker beat
docker compose -f docker-compose.prod.yml exec db pg_dump -U kvl kvl > backup.sql   # database backup
```
