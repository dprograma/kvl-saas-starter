"""Which gateway takes a new payment.

Staff set each gateway's scope in the staff console:

* local: payments in BILLING_LOCAL_CURRENCY (NGN by default)
* international: payments in any other currency
* both

A checkout goes to the enabled gateway with the lowest priority number whose
scope covers the payment, that supports the currency and whose keys are set.
Only new checkouts and card updates are routed. Renewals stay on the gateway
that holds the customer's saved card, because card tokens can't move between
providers.
"""
from django.conf import settings

from .gateways import GATEWAYS
from .models import GatewaySetting

LOCAL = GatewaySetting.Scope.LOCAL
INTERNATIONAL = GatewaySetting.Scope.INTERNATIONAL
BOTH = GatewaySetting.Scope.BOTH


def local_currency():
    return settings.BILLING_LOCAL_CURRENCY.upper()


def scope_for(currency):
    return LOCAL if currency.upper() == local_currency() else INTERNATIONAL


def ensure_settings():
    """Give every installed gateway a settings row. New gateways start switched off."""
    existing = set(GatewaySetting.objects.values_list("name", flat=True))
    missing = [GatewaySetting(name=name, enabled=False, scope=BOTH, priority=100) for name in GATEWAYS if name not in existing]
    if missing:
        GatewaySetting.objects.bulk_create(missing, ignore_conflicts=True)


def candidates(currency, rows=None):
    """Gateway names that could take a payment in this currency, best first."""
    currency = currency.upper()
    needed = scope_for(currency)
    if rows is None:
        ensure_settings()
        rows = GatewaySetting.objects.all()
    rows = sorted((r for r in rows if r.enabled and r.scope in (needed, BOTH)), key=lambda r: (r.priority, r.name))
    names = []
    for row in rows:
        cls = GATEWAYS.get(row.name)
        if cls and currency in cls.currencies and cls.is_configured():
            names.append(row.name)
    return names


def pick_gateway(currency, rows=None):
    found = candidates(currency, rows)
    return found[0] if found else None


def payable_currencies(currencies):
    """The subset of these currencies that some enabled gateway can charge."""
    ensure_settings()
    rows = list(GatewaySetting.objects.all())
    return {c for c in {c.upper() for c in currencies} if pick_gateway(c, rows)}
