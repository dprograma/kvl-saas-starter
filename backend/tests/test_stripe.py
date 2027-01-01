"""Stripe adapter: checkout, saved-card renewals, refunds and webhooks."""
import hashlib
import hmac
import json
import time
from urllib.parse import parse_qs

import pytest
import responses

from apps.billing.models import GatewaySetting, Payment, Subscription
from apps.billing.routing import pick_gateway
from apps.billing.tasks import process_renewals

from .test_billing import make_due

pytestmark = pytest.mark.django_db

ST = "https://api.stripe.com/v1"
SESSION = "cs_test_a1B2c3"
CHECKOUT_URL = f"https://checkout.stripe.com/c/pay/{SESSION}#fidkdWxOYHwnPyd1blpxYHZxWjA0"


@pytest.fixture
def stripe_on(plans):
    GatewaySetting.objects.update_or_create(name="stripe", defaults={"enabled": True, "scope": "international", "priority": 1})


def intent(ref, amount, status="succeeded", pi="pi_123"):
    return {
        "id": pi, "status": status, "amount": amount, "amount_received": amount if status == "succeeded" else 0,
        "currency": "usd", "customer": "cus_9", "metadata": {"reference": ref},
        "payment_method": {"id": "pm_4", "card": {"last4": "4242", "brand": "visa", "exp_month": 12, "exp_year": 2030}},
    }


def pay_with_stripe(client, org, price, rsps):
    rsps.post(f"{ST}/checkout/sessions", json={"id": SESSION, "url": CHECKOUT_URL})
    resp = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json")
    assert resp.status_code == 201 and resp.data["authorization_url"] == CHECKOUT_URL
    ref = resp.data["reference"]
    rsps.get(f"{ST}/checkout/sessions/{SESSION}", json={
        "id": SESSION, "status": "complete", "payment_status": "paid", "customer": "cus_9",
        "customer_details": {"email": "ada@example.com"}, "payment_intent": intent(ref, price.amount),
    })
    client.post(f"/api/billing/{org.id}/verify/", {"reference": ref}, format="json")
    return ref


def test_new_gateways_start_switched_off(plans):
    assert pick_gateway("USD") == "flutterwave"
    assert GatewaySetting.objects.get(name="stripe").enabled is False


def test_checkout_saves_the_card_for_renewals(stripe_on, client, org):
    from apps.billing.models import Price

    price = Price.objects.get(plan__code="growth", currency="USD", interval="month")
    with responses.RequestsMock() as rsps:
        ref = pay_with_stripe(client, org, price, rsps)
        form = parse_qs(rsps.calls[0].request.body)
        assert form["line_items[0][price_data][unit_amount]"] == [str(price.amount)]
        assert form["line_items[0][price_data][currency]"] == ["usd"]
        assert form["payment_intent_data[setup_future_usage]"] == ["off_session"]
        assert form["client_reference_id"] == [ref]
        assert rsps.calls[0].request.headers["Idempotency-Key"] == f"checkout-{ref}"
    sub = Subscription.objects.get(organization=org)
    assert sub.status == "active" and sub.gateway == "stripe"
    assert sub.auth_token == "cus_9:pm_4" and sub.card_last4 == "4242" and sub.card_brand == "VISA"
    assert Payment.objects.get(reference=ref).gateway_transaction_id == "pi_123"


def test_renewal_charges_off_session_and_handles_declines(stripe_on, client, org, settings):
    from apps.billing.models import Price

    price = Price.objects.get(plan__code="growth", currency="USD", interval="month")
    with responses.RequestsMock() as rsps:
        pay_with_stripe(client, org, price, rsps)
    sub = Subscription.objects.get(organization=org)
    make_due(sub)
    with responses.RequestsMock() as rsps:
        rsps.post(f"{ST}/payment_intents", json=intent("r", price.amount, pi="pi_renew"))
        process_renewals()
        form = parse_qs(rsps.calls[0].request.body)
        assert form["customer"] == ["cus_9"] and form["payment_method"] == ["pm_4"]
        assert form["off_session"] == ["true"] and form["confirm"] == ["true"]
    assert sub.payments.get(purpose="renewal").state == "success"

    sub.refresh_from_db()
    make_due(sub)
    with responses.RequestsMock() as rsps:
        rsps.post(f"{ST}/payment_intents", status=402, json={"error": {
            "type": "card_error", "message": "Your card was declined.",
            "payment_intent": intent("r2", price.amount, status="requires_payment_method", pi="pi_dec"),
        }})
        process_renewals()
    failed = sub.payments.get(purpose="renewal", state="failed")
    assert "declined" in failed.failure_reason.lower() and failed.gateway_transaction_id == "pi_dec"
    sub.refresh_from_db()
    assert sub.status == "past_due"


def test_verify_falls_back_to_search_by_reference(stripe_on):
    from apps.billing.gateways import get_gateway

    with responses.RequestsMock() as rsps:
        rsps.get(f"{ST}/payment_intents/search", json={"data": [intent("ref-x", 2900)]})
        result = get_gateway("stripe").verify("ref-x")
        assert "metadata%5B%27reference%27%5D" in rsps.calls[0].request.url
    assert result.succeeded and result.amount == 2900 and result.currency == "USD"
    with responses.RequestsMock() as rsps:
        rsps.get(f"{ST}/payment_intents/search", json={"data": []})
        assert get_gateway("stripe").verify("nope").status == "not_found"


def test_refund_uses_the_payment_intent(stripe_on):
    from apps.billing.gateways import GatewayError, get_gateway

    with responses.RequestsMock() as rsps:
        rsps.post(f"{ST}/refunds", json={"id": "re_1", "status": "succeeded"})
        get_gateway("stripe").refund(reference="ref-1", transaction_id="pi_123")
        assert parse_qs(rsps.calls[0].request.body)["payment_intent"] == ["pi_123"]
    with pytest.raises(GatewayError):
        get_gateway("stripe").refund(reference="ref-1", transaction_id="")


def _signed(body, secret="whsec_test", t=None):
    t = t or int(time.time())
    sig = hmac.new(secret.encode(), f"{t}.".encode() + body, hashlib.sha256).hexdigest()
    return f"t={t},v1={sig}"


def test_webhook_signature_is_checked(stripe_on, anon):
    body = json.dumps({"id": "evt_1", "type": "checkout.session.completed",
                       "data": {"object": {"client_reference_id": "unknown-ref"}}}).encode()
    url = "/api/billing/webhooks/stripe/"
    assert anon.post(url, body, content_type="application/json").status_code == 401
    assert anon.post(url, body, content_type="application/json", HTTP_STRIPE_SIGNATURE=_signed(body, "wrong")).status_code == 401
    stale = _signed(body, t=int(time.time()) - 3600)
    assert anon.post(url, body, content_type="application/json", HTTP_STRIPE_SIGNATURE=stale).status_code == 401
    assert anon.post(url, body, content_type="application/json", HTTP_STRIPE_SIGNATURE=_signed(body)).status_code == 200


def test_webhook_confirms_the_payment(stripe_on, client, org, anon):
    from apps.billing.models import Price

    price = Price.objects.get(plan__code="growth", currency="USD", interval="month")
    with responses.RequestsMock() as rsps:
        rsps.post(f"{ST}/checkout/sessions", json={"id": SESSION, "url": CHECKOUT_URL})
        ref = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json").data["reference"]
        rsps.get(f"{ST}/checkout/sessions/{SESSION}", json={
            "id": SESSION, "status": "complete", "customer": "cus_9", "customer_details": {"email": "ada@example.com"},
            "payment_intent": intent(ref, price.amount),
        })
        body = json.dumps({"id": "evt_2", "type": "payment_intent.succeeded",
                           "data": {"object": {"id": "pi_123", "metadata": {"reference": ref}}}}).encode()
        resp = anon.post("/api/billing/webhooks/stripe/", body, content_type="application/json", HTTP_STRIPE_SIGNATURE=_signed(body))
        assert resp.status_code == 200
    assert Subscription.objects.get(organization=org).status == "active"


def test_stripe_never_takes_ngn(stripe_on):
    GatewaySetting.objects.filter(name="stripe").update(scope="both", priority=0)
    assert pick_gateway("NGN") == "paystack"
    assert pick_gateway("USD") == "stripe"
