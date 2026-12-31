"""Paystack: https://paystack.com/docs/api/ (amounts are in kobo/pesewas/cents)."""
import hashlib
import hmac

from django.conf import settings

from .base import BaseGateway, ChargeResult, GatewayError


class PaystackGateway(BaseGateway):
    name = "paystack"
    label = "Paystack"
    # USD and the others work only once Paystack has enabled them on your account.
    currencies = ("NGN", "GHS", "ZAR", "KES", "USD")
    required_settings = ("PAYSTACK_SECRET_KEY",)
    base_url = "https://api.paystack.co"

    def _headers(self):
        if not settings.PAYSTACK_SECRET_KEY:
            raise GatewayError("PAYSTACK_SECRET_KEY is not set.")
        return {"Authorization": f"Bearer {settings.PAYSTACK_SECRET_KEY}", "Content-Type": "application/json"}

    def initialize(self, *, reference, email, amount, currency, callback_url, metadata):
        code, body = self._request(
            "POST",
            "/transaction/initialize",
            json={
                "reference": reference,
                "email": email,
                "amount": amount,
                "currency": currency,
                "callback_url": callback_url,
                "channels": ["card"],  # only cards return a reusable authorisation
                "metadata": metadata,
            },
        )
        if code != 200 or not body.get("status"):
            raise GatewayError(body.get("message", "Could not start Paystack checkout."))
        return body["data"]["authorization_url"]

    def _result(self, data, fallback_message=""):
        status = {"success": "success", "failed": "failed", "reversed": "failed"}.get(
            data.get("status"), "pending"
        )
        auth = data.get("authorization") or {}
        reusable = bool(auth.get("reusable"))
        return ChargeResult(
            status=status,
            amount=int(data.get("amount") or 0),
            currency=data.get("currency", ""),
            transaction_id=str(data.get("id", "")),
            message=data.get("gateway_response") or fallback_message,
            customer_email=(data.get("customer") or {}).get("email", ""),
            auth_token=auth.get("authorization_code", "") if reusable else "",
            card_last4=auth.get("last4", "") if reusable else "",
            card_brand=(auth.get("card_type") or auth.get("brand") or "").strip() if reusable else "",
            card_exp=f"{auth.get('exp_month')}/{auth.get('exp_year')}" if reusable and auth.get("exp_year") else "",
            raw=data,
        )

    def verify(self, reference):
        code, body = self._request("GET", f"/transaction/verify/{reference}")
        if code in (400, 404) or not body.get("status"):
            # Paystack has no such transaction yet (e.g. the customer never opened checkout).
            return ChargeResult(status="not_found", message=body.get("message", "Transaction not found."), raw=body)
        return self._result(body["data"])

    def charge_saved(self, *, auth_token, email, amount, currency, reference):
        code, body = self._request(
            "POST",
            "/transaction/charge_authorization",
            json={
                "authorization_code": auth_token,
                "email": email,
                "amount": amount,
                "currency": currency,
                "reference": reference,
            },
        )
        if not body.get("status") or not body.get("data"):
            return ChargeResult(status="failed", message=body.get("message", "Charge failed."), raw=body)
        return self._result(body["data"], body.get("message", ""))

    def refund(self, *, reference, transaction_id, amount=None):
        payload = {"transaction": reference}
        if amount:
            payload["amount"] = amount
        code, body = self._request("POST", "/refund", json=payload)
        if not body.get("status"):
            raise GatewayError(body.get("message", "Refund failed."))
        return body.get("data", {})

    def verify_webhook(self, request):
        signature = request.headers.get("x-paystack-signature", "")
        if not signature or not settings.PAYSTACK_SECRET_KEY:
            return False
        expected = hmac.new(settings.PAYSTACK_SECRET_KEY.encode(), request.body, hashlib.sha512).hexdigest()
        return hmac.compare_digest(expected, signature)

    def parse_webhook(self, payload):
        data = payload.get("data") or {}
        event = payload.get("event", "")
        return f"{event}:{data.get('id', data.get('reference', ''))}", event, data.get("reference")
