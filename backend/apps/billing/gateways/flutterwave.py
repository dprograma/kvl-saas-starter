"""Flutterwave v3: https://developer.flutterwave.com/docs (amounts are in major units)."""
import hmac
from decimal import Decimal

from django.conf import settings

from .base import BaseGateway, ChargeResult, GatewayError


def to_major(amount):
    return str((Decimal(amount) / 100).quantize(Decimal("0.01")))


def to_minor(amount):
    return int((Decimal(str(amount or 0)) * 100).quantize(Decimal("1")))


class FlutterwaveGateway(BaseGateway):
    name = "flutterwave"
    label = "Flutterwave"
    currencies = ("NGN", "USD", "GBP", "EUR", "GHS", "KES", "ZAR", "UGX", "TZS", "RWF", "XAF", "XOF")
    required_settings = ("FLUTTERWAVE_SECRET_KEY", "FLUTTERWAVE_WEBHOOK_HASH")
    base_url = "https://api.flutterwave.com/v3"

    def _headers(self):
        if not settings.FLUTTERWAVE_SECRET_KEY:
            raise GatewayError("FLUTTERWAVE_SECRET_KEY is not set.")
        return {"Authorization": f"Bearer {settings.FLUTTERWAVE_SECRET_KEY}", "Content-Type": "application/json"}

    def initialize(self, *, reference, email, amount, currency, callback_url, metadata):
        code, body = self._request(
            "POST",
            "/payments",
            json={
                "tx_ref": reference,
                "amount": to_major(amount),
                "currency": currency,
                "redirect_url": callback_url,
                "payment_options": "card",
                "customer": {"email": email},
                "meta": metadata,
                "customizations": {"title": settings.APP_NAME},
            },
        )
        if code != 200 or body.get("status") != "success":
            raise GatewayError(body.get("message", "Could not start Flutterwave checkout."))
        return body["data"]["link"]

    def _result(self, data, fallback_message=""):
        status = {"successful": "success", "failed": "failed", "cancelled": "failed"}.get(data.get("status"), "pending")
        card = data.get("card") or {}
        return ChargeResult(
            status=status,
            amount=to_minor(data.get("amount")),
            currency=data.get("currency", ""),
            transaction_id=str(data.get("id", "")),
            message=data.get("processor_response") or fallback_message,
            customer_email=(data.get("customer") or {}).get("email", ""),
            auth_token=card.get("token", ""),
            card_last4=card.get("last_4digits", ""),
            card_brand=(card.get("type") or "").strip(),
            card_exp=card.get("expiry", ""),
            raw=data,
        )

    def verify(self, reference):
        code, body = self._request("GET", "/transactions/verify_by_reference", params={"tx_ref": reference})
        if body.get("status") != "success" or not body.get("data"):
            # Flutterwave has no such transaction yet (e.g. the customer never paid).
            return ChargeResult(status="not_found", message=body.get("message", "Transaction not found."), raw=body)
        return self._result(body["data"])

    def charge_saved(self, *, auth_token, email, amount, currency, reference):
        code, body = self._request(
            "POST",
            "/tokenized-charges",
            json={
                "token": auth_token,
                "email": email,
                "amount": to_major(amount),
                "currency": currency,
                "tx_ref": reference,
            },
        )
        if body.get("status") != "success" or not body.get("data"):
            return ChargeResult(status="failed", message=body.get("message", "Charge failed."), raw=body)
        return self._result(body["data"], body.get("message", ""))

    def refund(self, *, reference, transaction_id, amount=None):
        payload = {"amount": to_major(amount)} if amount else {}
        code, body = self._request("POST", f"/transactions/{transaction_id}/refund", json=payload)
        if body.get("status") != "success":
            raise GatewayError(body.get("message", "Refund failed."))
        return body.get("data", {})

    def verify_webhook(self, request):
        expected = settings.FLUTTERWAVE_WEBHOOK_HASH
        received = request.headers.get("verif-hash", "")
        return bool(expected) and hmac.compare_digest(expected, received)

    def parse_webhook(self, payload):
        data = payload.get("data") or {}
        event = payload.get("event") or payload.get("event.type", "")
        return f"{event}:{data.get('id', data.get('tx_ref', ''))}", event, data.get("tx_ref")
