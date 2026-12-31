"""Staff-managed gateway routing: local vs international, priority, on/off."""
import pytest
import responses

from apps.audit.models import AuditLog
from apps.billing.models import GatewaySetting, Subscription
from apps.billing.routing import pick_gateway
from apps.billing.tasks import process_renewals

from .test_billing import FLW, PS, activate
from .test_staff import staff, superuser  # noqa: F401 (fixtures)

pytestmark = pytest.mark.django_db


def checkout(client, org, price):
    return client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json")


def test_defaults_keep_paystack_local_and_flutterwave_international(plans):
    assert pick_gateway("NGN") == "paystack"
    assert pick_gateway("USD") == "flutterwave"
    assert pick_gateway("GHS") == "flutterwave"


def test_staff_see_gateways_and_routing(plans, staff):
    data = staff.get("/api/staff/gateways/").data
    assert data["local_currency"] == "NGN"
    by_name = {g["name"]: g for g in data["gateways"]}
    assert by_name["paystack"]["scope"] == "local" and by_name["paystack"]["configured"]
    assert by_name["flutterwave"]["scope"] == "international"
    route = {r["currency"]: r["gateway"] for r in data["routing"]}
    assert route == {"NGN": "paystack", "USD": "flutterwave"}


def test_only_superusers_change_gateways(plans, staff, client):
    assert staff.patch("/api/staff/gateways/paystack/", {"enabled": False}, format="json").status_code == 403
    assert client.get("/api/staff/gateways/").status_code == 403


def test_flutterwave_can_take_local_payments_too(plans, client, org, superuser):
    resp = superuser.patch("/api/staff/gateways/flutterwave/", {"scope": "both", "priority": 1}, format="json")
    assert resp.status_code == 200
    with responses.RequestsMock() as rsps:
        rsps.post(f"{FLW}/payments", json={"status": "success", "data": {"link": "https://checkout.flutterwave.com/x"}})
        assert checkout(client, org, plans["growth:NGN:month"]).status_code == 201
    log = AuditLog.objects.get(action="staff.gateway_updated")
    assert log.changes["scope"] == ["international", "both"]


def test_switching_a_gateway_off_falls_back_or_hides_the_currency(plans, client, org, superuser, anon):
    superuser.patch("/api/staff/gateways/paystack/", {"scope": "both", "priority": 50}, format="json")
    resp = superuser.patch("/api/staff/gateways/flutterwave/", {"enabled": False}, format="json")
    assert resp.data["warnings"] == []
    assert pick_gateway("USD") == "paystack"  # next in line

    resp = superuser.patch("/api/staff/gateways/paystack/", {"scope": "local"}, format="json")
    assert "USD" in resp.data["warnings"][0]
    usd = checkout(client, org, plans["growth:USD:month"])
    assert usd.status_code == 400 and "USD" in usd.data["error"]["message"]
    shown = {p["currency"] for plan in anon.get("/api/billing/plans/").data for p in plan["prices"]}
    assert shown == {"NGN"}


def test_gateway_without_keys_is_skipped_and_cannot_be_switched_on(plans, superuser, settings):
    superuser.patch("/api/staff/gateways/flutterwave/", {"enabled": False}, format="json")
    settings.FLUTTERWAVE_SECRET_KEY = ""
    resp = superuser.patch("/api/staff/gateways/flutterwave/", {"enabled": True}, format="json")
    assert resp.status_code == 400 and "FLUTTERWAVE_SECRET_KEY" in resp.data["error"]["message"]
    GatewaySetting.objects.filter(name="flutterwave").update(enabled=True)
    assert pick_gateway("USD") is None


def test_bad_values_are_rejected(plans, superuser):
    assert superuser.patch("/api/staff/gateways/paystack/", {"scope": "mars"}, format="json").status_code == 400
    assert superuser.patch("/api/staff/gateways/paystack/", {"priority": "x"}, format="json").status_code == 400
    assert superuser.patch("/api/staff/gateways/nope/", {"enabled": True}, format="json").status_code == 404


def test_renewals_stay_on_the_customers_gateway_after_it_is_switched_off(plans, client, org, superuser):
    activate(client, org, plans["growth:NGN:month"])
    superuser.patch("/api/staff/gateways/paystack/", {"enabled": False}, format="json")
    sub = Subscription.objects.get(organization=org)
    data = superuser.get("/api/staff/gateways/").data
    assert {g["name"]: g for g in data["gateways"]}["paystack"]["active_subscriptions"] == 1
    from django.utils import timezone

    sub.current_period_end = timezone.now()
    sub.save()
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/charge_authorization", json={"status": True, "data": {
            "status": "success", "reference": "r", "amount": sub.price.amount, "currency": "NGN", "id": 77,
            "customer": {"email": "ada@example.com"},
        }})
        process_renewals()
    assert sub.payments.filter(purpose="renewal", gateway="paystack", state="success").count() == 1
