import hashlib
import hmac
import itertools
import json
from datetime import timedelta

import pytest
import responses
from django.core import mail
from django.utils import timezone

from apps.billing import services
from apps.billing.models import Payment, Status, Subscription
from apps.billing.tasks import process_renewals

pytestmark = pytest.mark.django_db

PS = "https://api.paystack.co"
FLW = "https://api.flutterwave.com/v3"


_txn_ids = itertools.count(1000)


def paystack_txn(reference, amount, status="success", reusable=True):
    return {
        "status": True,
        "message": "ok",
        "data": {
            "id": next(_txn_ids),
            "reference": reference,
            "status": status,
            "amount": amount,
            "currency": "NGN",
            "gateway_response": "Approved" if status == "success" else "Insufficient Funds",
            "customer": {"email": "ada@example.com"},
            "authorization": {
                "authorization_code": "AUTH_abc123",
                "reusable": reusable,
                "last4": "4081",
                "card_type": "visa ",
                "exp_month": "12",
                "exp_year": "2030",
            },
        },
    }


def checkout_and_pay(client, org, price, rsps):
    rsps.post(f"{PS}/transaction/initialize", json={"status": True, "data": {"authorization_url": "https://checkout.paystack.com/x"}})
    resp = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json")
    assert resp.status_code == 201, resp.data
    ref = resp.data["reference"]
    rsps.get(f"{PS}/transaction/verify/{ref}", json=paystack_txn(ref, price.amount))
    resp = client.post(f"/api/billing/{org.id}/verify/", {"reference": ref}, format="json")
    assert resp.status_code == 200, resp.data
    return ref, resp


def test_new_org_gets_trial(plans, org):
    sub = org.subscription
    assert sub.status == Status.TRIALING and sub.price.plan.code == "starter"
    assert sub.is_usable and not sub.has_payment_method


def test_public_plans(plans, anon):
    resp = anon.get("/api/billing/plans/")
    assert [p["code"] for p in resp.data] == ["starter", "growth", "business"]
    assert len(resp.data[0]["prices"]) == 4


def test_checkout_activates_and_saves_encrypted_card(plans, client, org):
    price = plans["growth:NGN:month"]
    with responses.RequestsMock() as rsps:
        ref, resp = checkout_and_pay(client, org, price, rsps)
        # Verifying again is a no-op and does not call the gateway.
        client.post(f"/api/billing/{org.id}/verify/", {"reference": ref}, format="json")
        assert len([c for c in rsps.calls if "verify" in c.request.url]) == 1
    sub = Subscription.objects.get(organization=org)
    assert sub.status == Status.ACTIVE and sub.price == price
    assert sub.card_last4 == "4081" and sub.card_brand == "visa"
    assert sub.auth_token == "AUTH_abc123"
    assert "AUTH_abc123" not in sub._auth_token  # stored encrypted
    assert (sub.current_period_end - sub.current_period_start).days in (28, 29, 30, 31)
    assert resp.data["subscription"]["plan"]["code"] == "growth"
    assert any("Payment received" in m.subject for m in mail.outbox)


def test_underpayment_is_rejected(plans, client, org):
    price = plans["growth:NGN:month"]
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/initialize", json={"status": True, "data": {"authorization_url": "u"}})
        ref = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json").data["reference"]
        rsps.get(f"{PS}/transaction/verify/{ref}", json=paystack_txn(ref, 100))
        client.post(f"/api/billing/{org.id}/verify/", {"reference": ref}, format="json")
    assert Payment.objects.get(reference=ref).state == Payment.State.FAILED
    assert Subscription.objects.get(organization=org).status == Status.TRIALING


def activate(client, org, price):
    with responses.RequestsMock() as rsps:
        checkout_and_pay(client, org, price, rsps)
    sub = Subscription.objects.get(organization=org)
    return sub


def make_due(sub):
    sub.current_period_end = timezone.now() - timedelta(minutes=1)
    sub.save(update_fields=["current_period_end"])


def test_renewal_success_keeps_billing_date(plans, client, org):
    sub = activate(client, org, plans["starter:NGN:month"])
    make_due(sub)
    old_end = Subscription.objects.get(pk=sub.pk).current_period_end
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/charge_authorization", json=paystack_txn("r", 1_000_000))
        process_renewals()
        body = json.loads(rsps.calls[0].request.body)
        assert body["authorization_code"] == "AUTH_abc123" and body["amount"] == 1_000_000
    sub.refresh_from_db()
    assert sub.status == Status.ACTIVE and sub.current_period_start == old_end
    assert sub.payments.filter(purpose="renewal", state="success").count() == 1


def test_failed_renewal_retries_then_expires(plans, client, org, settings):
    settings.BILLING_RETRY_SCHEDULE_DAYS = [1, 3]
    sub = activate(client, org, plans["starter:NGN:month"])
    make_due(sub)
    with responses.RequestsMock() as rsps:
        # Each charge attempt is a new transaction at Paystack.
        rsps.add_callback(
            responses.POST, f"{PS}/transaction/charge_authorization",
            callback=lambda req: (200, {}, json.dumps(paystack_txn("r", 1_000_000, status="failed"))),
        )
        process_renewals()
        sub.refresh_from_db()
        assert sub.status == Status.PAST_DUE and sub.retry_count == 1
        assert sub.is_usable  # grace period keeps access
        assert any("payment failed" in m.subject for m in mail.outbox)

        process_renewals()  # not due for retry yet
        assert len(rsps.calls) == 1

        for _ in range(2):
            Subscription.objects.filter(pk=sub.pk).update(next_retry_at=timezone.now() - timedelta(minutes=1))
            process_renewals()
    sub.refresh_from_db()
    assert sub.status == Status.EXPIRED and not sub.is_usable
    assert any("has ended" in m.subject for m in mail.outbox)


def test_pay_now_after_failure_restarts_period(plans, client, org):
    sub = activate(client, org, plans["starter:NGN:month"])
    Subscription.objects.filter(pk=sub.pk).update(status=Status.PAST_DUE, retry_count=1)
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/initialize", json={"status": True, "data": {"authorization_url": "u"}})
        ref = client.post(f"/api/billing/{org.id}/pay-now/").data["reference"]
        rsps.get(f"{PS}/transaction/verify/{ref}", json=paystack_txn(ref, 1_000_000))
        client.post(f"/api/billing/{org.id}/verify/", {"reference": ref}, format="json")
    sub.refresh_from_db()
    assert sub.status == Status.ACTIVE and sub.retry_count == 0
    assert sub.current_period_start > timezone.now() - timedelta(minutes=1)


def test_cancel_at_period_end_then_expire(plans, client, org):
    sub = activate(client, org, plans["starter:NGN:month"])
    assert client.post(f"/api/billing/{org.id}/cancel/").data["cancel_at_period_end"] is True
    make_due(sub)
    process_renewals()  # no gateway call expected: RequestsMock not active, a call would hit the network
    sub.refresh_from_db()
    assert sub.status == Status.EXPIRED


def test_plan_change_applies_at_renewal(plans, client, org):
    sub = activate(client, org, plans["starter:NGN:month"])
    growth = plans["growth:NGN:month"]
    resp = client.post(f"/api/billing/{org.id}/change-plan/", {"price_id": growth.id}, format="json")
    assert resp.data["pending_plan"]["code"] == "growth"
    make_due(sub)
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/charge_authorization", json=paystack_txn("r", growth.amount))
        process_renewals()
        assert json.loads(rsps.calls[0].request.body)["amount"] == growth.amount
    sub.refresh_from_db()
    assert sub.price == growth and sub.pending_price is None


def test_trial_expires_without_card(plans, org):
    make_due(org.subscription)
    process_renewals()
    org.subscription.refresh_from_db()
    assert org.subscription.status == Status.EXPIRED
    assert services.get_limits(org) == {}


def test_paystack_webhook_signature_and_dedup(plans, client, org, anon):
    price = plans["growth:NGN:month"]
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/initialize", json={"status": True, "data": {"authorization_url": "u"}})
        ref = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json").data["reference"]
        rsps.get(f"{PS}/transaction/verify/{ref}", json=paystack_txn(ref, price.amount))
        body = json.dumps({"event": "charge.success", "data": {"id": 999, "reference": ref}}).encode()
        sig = hmac.new(b"sk_test_dummy", body, hashlib.sha512).hexdigest()
        bad = anon.post("/api/billing/webhooks/paystack/", body, content_type="application/json", HTTP_X_PAYSTACK_SIGNATURE="x")
        assert bad.status_code == 401
        ok = anon.post("/api/billing/webhooks/paystack/", body, content_type="application/json", HTTP_X_PAYSTACK_SIGNATURE=sig)
        assert ok.status_code == 200
        again = anon.post("/api/billing/webhooks/paystack/", body, content_type="application/json", HTTP_X_PAYSTACK_SIGNATURE=sig)
        assert again.status_code == 200
        assert len([c for c in rsps.calls if "verify" in c.request.url]) == 1
    assert Subscription.objects.get(organization=org).status == Status.ACTIVE


def test_flutterwave_checkout_for_usd(plans, client, org):
    price = plans["growth:USD:month"]
    with responses.RequestsMock() as rsps:
        rsps.post(f"{FLW}/payments", json={"status": "success", "data": {"link": "https://checkout.flutterwave.com/x"}})
        resp = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json")
        assert resp.data["authorization_url"].startswith("https://checkout.flutterwave.com")
        ref = resp.data["reference"]
        assert json.loads(rsps.calls[0].request.body)["amount"] == "29.00"
        rsps.get(
            f"{FLW}/transactions/verify_by_reference",
            json={"status": "success", "data": {
                "id": 55, "tx_ref": ref, "status": "successful", "amount": 29, "currency": "USD",
                "customer": {"email": "ada@example.com"},
                "card": {"token": "flw-t1-abc", "last_4digits": "1111", "type": "MASTERCARD", "expiry": "09/31"},
            }},
        )
        client.post(f"/api/billing/{org.id}/verify/", {"reference": ref}, format="json")
    sub = Subscription.objects.get(organization=org)
    assert sub.status == Status.ACTIVE and sub.gateway == "flutterwave" and sub.auth_token == "flw-t1-abc"


def test_flutterwave_webhook_hash(anon):
    body = json.dumps({"event": "charge.completed", "data": {"id": 1, "tx_ref": "unknown"}})
    assert anon.post("/api/billing/webhooks/flutterwave/", body, content_type="application/json").status_code == 401
    ok = anon.post("/api/billing/webhooks/flutterwave/", body, content_type="application/json", HTTP_VERIF_HASH="test-hash")
    assert ok.status_code == 200


def test_member_cannot_checkout(plans, org):
    from rest_framework.test import APIClient

    from apps.accounts.models import User
    from apps.orgs.models import Membership

    m = User.objects.create_user(email="m@example.com", password="S3cure-pass-123")
    Membership.objects.create(organization=org, user=m, role="member")
    c = APIClient()
    c.force_authenticate(m)
    resp = c.post(f"/api/billing/{org.id}/checkout/", {"price_id": plans["starter:NGN:month"].id}, format="json")
    assert resp.status_code == 403
