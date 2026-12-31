from dataclasses import dataclass, field

import requests


class GatewayError(Exception):
    """The gateway could not be reached or rejected the request."""


@dataclass
class ChargeResult:
    status: str  # "success" | "failed" | "pending" | "not_found"
    amount: int = 0  # minor units
    currency: str = ""
    transaction_id: str = ""
    message: str = ""
    customer_email: str = ""
    # Reusable card authorisation, when the gateway returned one.
    auth_token: str = ""
    card_last4: str = ""
    card_brand: str = ""
    card_exp: str = ""
    raw: dict = field(default_factory=dict)

    @property
    def succeeded(self):
        return self.status == "success"


class BaseGateway:
    name = ""
    label = ""
    base_url = ""
    timeout = 30
    # Currencies this provider can charge. Routing never sends any other currency here.
    currencies = ()
    # Settings that must be non-empty before the gateway can take payments.
    required_settings = ()

    @classmethod
    def missing_settings(cls):
        from django.conf import settings

        return [key for key in cls.required_settings if not getattr(settings, key, "")]

    @classmethod
    def is_configured(cls):
        return not cls.missing_settings()

    def _headers(self):
        raise NotImplementedError

    def _request(self, method, path, **kwargs):
        try:
            resp = requests.request(
                method, f"{self.base_url}{path}", headers=self._headers(), timeout=self.timeout, **kwargs
            )
        except requests.RequestException as exc:
            raise GatewayError(f"{self.name} is unreachable: {exc}") from exc
        try:
            body = resp.json()
        except ValueError:
            body = {"message": resp.text[:200]}
        if resp.status_code in (401, 403):
            # A bad or missing key is our problem, not the customer's: never mark a payment failed for it.
            raise GatewayError(f"{self.name} rejected our API key ({resp.status_code}): {body.get('message', '')}")
        if resp.status_code >= 500:
            raise GatewayError(f"{self.name} error {resp.status_code}: {body.get('message', '')}")
        return resp.status_code, body

    # Interface -------------------------------------------------------------
    def initialize(self, *, reference, email, amount, currency, callback_url, metadata):
        """Start a hosted checkout. Returns the URL to send the customer to."""
        raise NotImplementedError

    def verify(self, reference):
        """Look up a transaction by our reference. Returns a ChargeResult."""
        raise NotImplementedError

    def charge_saved(self, *, auth_token, email, amount, currency, reference):
        """Charge a saved card without the customer present. Returns a ChargeResult."""
        raise NotImplementedError

    def refund(self, *, reference, transaction_id, amount=None):
        raise NotImplementedError

    def verify_webhook(self, request):
        """Return True when the request really came from the gateway."""
        raise NotImplementedError

    def parse_webhook(self, payload):
        """Return (event_id, event_type, reference) from a webhook body."""
        raise NotImplementedError
