"""Stripe: https://docs.stripe.com/api (amounts are in the currency's minor unit).

Uses Stripe Checkout in payment mode and saves the card for off-session
renewals, the same way the Paystack and Flutterwave adapters work: this app
schedules and charges renewals itself, so Stripe Billing is not used.

Stripe does not onboard businesses registered in Nigeria. You need a Stripe
account in a supported country (for example a US company through Stripe Atlas).
"""
import hashlib
import hmac
import re
import time

import requests
from django.conf import settings

from .base import BaseGateway, ChargeResult, GatewayError

SESSION_ID = re.compile(r"cs_(?:test|live)_[A-Za-z0-9]+")


def _form(data, prefix=""):
    """Flatten nested dicts and lists into Stripe's form encoding (a[b][0]=c)."""
    out = {}
    items = data.items() if isinstance(data, dict) else enumerate(data)
    for key, value in items:
        name = f"{prefix}[{key}]" if prefix else str(key)
        if isinstance(value, (dict, list, tuple)):
            out.update(_form(value, name))
        elif isinstance(value, bool):
            out[name] = "true" if value else "false"
        elif value is not None:
            out[name] = str(value)
    return out


class StripeGateway(BaseGateway):
    name = "stripe"
    label = "Stripe"
    base_url = "https://api.stripe.com/v1"
    # Two-decimal currencies only: the kit stores every amount in hundredths.
    currencies = ("USD", "EUR", "GBP", "CAD", "AUD", "ZAR")
    required_settings = ("STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET")
    webhook_tolerance = 300  # seconds

    def _headers(self):
        if not settings.STRIPE_SECRET_KEY:
            raise GatewayError("STRIPE_SECRET_KEY is not set.")
        return {"Authorization": f"Bearer {settings.STRIPE_SECRET_KEY}"}

    def _post(self, path, data, idempotency_key=None):
        headers = self._headers()
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        try:
            resp = requests.post(f"{self.base_url}{path}", data=_form(data), headers=headers, timeout=self.timeout)
        except requests.RequestException as exc:
            raise GatewayError(f"stripe is unreachable: {exc}") from exc
        body = resp.json() if resp.content else {}
        if resp.status_code in (401, 403):
            raise GatewayError(f"stripe rejected our API key ({resp.status_code}): {self._message(body)}")
        if resp.status_code >= 500:
            raise GatewayError(f"stripe error {resp.status_code}: {self._message(body)}")
        return resp.status_code, body

    @staticmethod
    def _message(body):
        return (body.get("error") or {}).get("message", "")

    # Results ---------------------------------------------------------------------
    def _from_intent(self, pi, email="", fallback_message=""):
        status = {"succeeded": "success", "canceled": "failed", "requires_payment_method": "failed"}.get(
            pi.get("status"), "pending"
        )
        pm = pi.get("payment_method") if isinstance(pi.get("payment_method"), dict) else {}
        card = pm.get("card") or {}
        customer = pi.get("customer")
        customer = customer.get("id") if isinstance(customer, dict) else customer
        reusable = bool(customer and pm.get("id") and card)
        error = pi.get("last_payment_error") or {}
        return ChargeResult(
            status=status,
            amount=int(pi.get("amount_received") or pi.get("amount") or 0) if status == "success" else int(pi.get("amount") or 0),
            currency=(pi.get("currency") or "").upper(),
            transaction_id=pi.get("id", ""),
            message=error.get("message") or fallback_message,
            customer_email=email or pi.get("receipt_email") or "",
            auth_token=f"{customer}:{pm['id']}" if reusable else "",
            card_last4=card.get("last4", "") if reusable else "",
            card_brand=(card.get("brand") or "").upper() if reusable else "",
            card_exp=f"{card.get('exp_month')}/{card.get('exp_year')}" if reusable and card.get("exp_year") else "",
            raw=pi,
        )

    def _from_session(self, session):
        email = (session.get("customer_details") or {}).get("email", "")
        pi = session.get("payment_intent")
        if isinstance(pi, dict):
            if not pi.get("customer"):
                pi = {**pi, "customer": session.get("customer")}
            result = self._from_intent(pi, email)
            result.raw = session
            return result
        if session.get("status") == "expired":
            return ChargeResult(status="failed", message="Checkout expired.", raw=session)
        return ChargeResult(status="pending", raw=session, customer_email=email)

    # Interface -------------------------------------------------------------------
    def initialize(self, *, reference, email, amount, currency, callback_url, metadata):
        code, body = self._post(
            "/checkout/sessions",
            {
                "mode": "payment",
                "client_reference_id": reference,
                "customer_email": email,
                "customer_creation": "always",
                "payment_method_types": ["card"],
                "line_items": [{
                    "quantity": 1,
                    "price_data": {
                        "currency": currency.lower(),
                        "unit_amount": amount,
                        "product_data": {"name": f"{settings.APP_NAME} subscription"},
                    },
                }],
                "payment_intent_data": {
                    "setup_future_usage": "off_session",  # lets us charge renewals
                    "metadata": {**metadata, "reference": reference},
                },
                "metadata": {**metadata, "reference": reference},
                "success_url": callback_url,
                "cancel_url": callback_url,
            },
            idempotency_key=f"checkout-{reference}",
        )
        if code != 200 or not body.get("url"):
            raise GatewayError(self._message(body) or "Could not start Stripe checkout.")
        return body["url"]

    def verify(self, reference):
        from ..models import Payment

        payment = Payment.objects.filter(reference=reference).values("checkout_url", "gateway_transaction_id").first() or {}
        match = SESSION_ID.search(payment.get("checkout_url") or "")
        if match:
            code, body = self._request(
                "GET", f"/checkout/sessions/{match.group(0)}", params={"expand[]": "payment_intent.payment_method"}
            )
            if code == 200:
                return self._from_session(body)
        txn = payment.get("gateway_transaction_id") or ""
        if txn.startswith("pi_"):
            code, body = self._request("GET", f"/payment_intents/{txn}", params={"expand[]": "payment_method"})
            if code == 200:
                return self._from_intent(body)
        # A renewal whose response never reached us: find it by our reference.
        code, body = self._request(
            "GET", "/payment_intents/search",
            params={"query": f"metadata['reference']:'{reference}'", "expand[]": "data.payment_method"},
        )
        found = (body.get("data") or []) if code == 200 else []
        if not found:
            return ChargeResult(status="not_found", message="Stripe has no payment for this reference yet.", raw=body)
        return self._from_intent(found[0])

    def charge_saved(self, *, auth_token, email, amount, currency, reference):
        customer, _, payment_method = auth_token.partition(":")
        if not customer or not payment_method:
            return ChargeResult(status="failed", message="No reusable Stripe card on file.")
        code, body = self._post(
            "/payment_intents",
            {
                "amount": amount,
                "currency": currency.lower(),
                "customer": customer,
                "payment_method": payment_method,
                "off_session": True,
                "confirm": True,
                "receipt_email": email,
                "metadata": {"reference": reference},
                "expand": ["payment_method"],
            },
            idempotency_key=f"renewal-{reference}",
        )
        if code == 200:
            return self._from_intent(body, email)
        error = body.get("error") or {}
        pi = error.get("payment_intent")
        if pi:  # declined or needs authentication: the customer must pay on-session
            result = self._from_intent(pi, email, error.get("message", ""))
            result.status = "failed"
            result.message = error.get("message") or result.message
            return result
        return ChargeResult(status="failed", message=error.get("message", "Charge failed."), raw=body)

    def refund(self, *, reference, transaction_id, amount=None):
        if not transaction_id.startswith("pi_"):
            raise GatewayError("Stripe refunds need the PaymentIntent id.")
        data = {"payment_intent": transaction_id, "metadata": {"reference": reference}}
        if amount:
            data["amount"] = amount
        code, body = self._post("/refunds", data, idempotency_key=f"refund-{reference}-{amount or 'full'}")
        if code != 200:
            raise GatewayError(self._message(body) or "Refund failed.")
        return body

    def verify_webhook(self, request):
        secret = settings.STRIPE_WEBHOOK_SECRET
        header = request.headers.get("stripe-signature", "")
        if not secret or not header:
            return False
        parts = {}
        for item in header.split(","):
            key, _, value = item.partition("=")
            parts.setdefault(key.strip(), []).append(value.strip())
        try:
            timestamp = int(parts.get("t", ["0"])[0])
        except ValueError:
            return False
        if abs(time.time() - timestamp) > self.webhook_tolerance:
            return False
        signed = f"{timestamp}.".encode() + request.body
        expected = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
        return any(hmac.compare_digest(expected, sig) for sig in parts.get("v1", []))

    def parse_webhook(self, payload):
        obj = (payload.get("data") or {}).get("object") or {}
        reference = (obj.get("metadata") or {}).get("reference") or obj.get("client_reference_id")
        return payload.get("id", ""), payload.get("type", ""), reference
