"""Payment gateway adapters.

To add a provider, write an adapter (see base.py), add it to GATEWAYS below and
put its keys in the environment. Staff then switch it on and choose whether it
handles local payments, international payments or both in Staff console →
Payment gateways. See billing/routing.py for how a gateway is picked.
"""
from .base import BaseGateway, ChargeResult, GatewayError
from .flutterwave import FlutterwaveGateway
from .paystack import PaystackGateway
from .stripe import StripeGateway

GATEWAYS = {
    PaystackGateway.name: PaystackGateway,
    FlutterwaveGateway.name: FlutterwaveGateway,
    StripeGateway.name: StripeGateway,
}


def get_gateway(name):
    """The adapter for a gateway by name, whether or not it is switched on.

    Renewals, refunds, webhooks and reconciliation use this, so customers who
    paid through a gateway keep working after staff switch it off."""
    try:
        return GATEWAYS[name]()
    except KeyError as exc:
        raise GatewayError(f"Unknown gateway: {name}") from exc


def gateway_for_currency(currency):
    """The gateway that new checkouts in this currency should use."""
    from ..routing import pick_gateway

    name = pick_gateway(currency)
    if not name:
        raise GatewayError(f"Payments in {currency.upper()} aren't available right now.")
    return get_gateway(name)


__all__ = ["BaseGateway", "ChargeResult", "GatewayError", "GATEWAYS", "get_gateway", "gateway_for_currency"]
