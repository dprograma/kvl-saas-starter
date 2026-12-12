from django.conf import settings

from .base import ChargeResult, GatewayError
from .flutterwave import FlutterwaveGateway
from .paystack import PaystackGateway

GATEWAYS = {
    PaystackGateway.name: PaystackGateway,
    FlutterwaveGateway.name: FlutterwaveGateway,
}


def get_gateway(name):
    try:
        return GATEWAYS[name]()
    except KeyError as exc:
        raise GatewayError(f"Unknown gateway: {name}") from exc


def gateway_for_currency(currency):
    name = settings.BILLING_GATEWAY_BY_CURRENCY.get(currency.upper())
    if not name:
        raise GatewayError(f"No payment gateway is configured for {currency}.")
    return get_gateway(name)


__all__ = ["ChargeResult", "GatewayError", "get_gateway", "gateway_for_currency"]
