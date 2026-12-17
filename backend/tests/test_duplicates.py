"""One open payment per organisation, and no period paid for twice."""
import pytest
import responses
from django.db import IntegrityError

from apps.billing import services
from apps.billing.models import Payment, Status, Subscription

from .test_billing import PS, activate, make_due, paystack_txn

pytestmark = pytest.mark.django_db
INIT = {"status": True, "data": {"authorization_url": "https://checkout.paystack.com/abc"}}
ABANDONED = {"status": False, "message": "Transaction reference not found"}


def checkout(client, org, price):
    return client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json")


def test_second_checkout_for_same_plan_reuses_the_open_link(plans, client, org):
    price = plans["growth:NGN:month"]
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/initialize", json=INIT)
        first = checkout(client, org, price)
        rsps.get(f"{PS}/transaction/verify/{first.data['reference']}", status=400, json=ABANDONED)
        second = checkout(client, org, price)
        assert len([c for c in rsps.calls if "initialize" in c.request.url]) == 1
    assert second.status_code == 201
    assert second.data == first.data
    assert Payment.objects.count() == 1


def test_open_payment_that_was_paid_blocks_a_new_checkout(plans, client, org):
    growth, starter = plans["growth:NGN:month"], plans["starter:NGN:month"]
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/initialize", json=INIT)
        ref = checkout(client, org, growth).data["reference"]
        rsps.get(f"{PS}/transaction/verify/{ref}", json=paystack_txn(ref, growth.amount))
        resp = checkout(client, org, starter)
    assert resp.status_code == 409 and resp.data["error"]["code"] == "payment_in_progress"
    assert Subscription.objects.get(organization=org).price == growth
    assert Payment.objects.count() == 1


def test_paying_two_checkout_links_refunds_the_second(plans, client, org):
    growth, starter = plans["growth:NGN:month"], plans["starter:NGN:month"]
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/initialize", json=INIT)
        ref_a = checkout(client, org, growth).data["reference"]
        rsps.get(f"{PS}/transaction/verify/{ref_a}", status=400, json=ABANDONED)
        ref_b = checkout(client, org, starter).data["reference"]  # changed their mind
    assert ref_a != ref_b
    with responses.RequestsMock() as rsps:
        rsps.get(f"{PS}/transaction/verify/{ref_b}", json=paystack_txn(ref_b, starter.amount))
        services.confirm_payment(ref_b)
        end = Subscription.objects.get(organization=org).current_period_end
        # ...and then also paid the first link.
        rsps.get(f"{PS}/transaction/verify/{ref_a}", json=paystack_txn(ref_a, growth.amount))
        rsps.post(f"{PS}/refund", json={"status": True, "data": {}})
        services.confirm_payment(ref_a)
    sub = Subscription.objects.get(organization=org)
    assert sub.price == starter and sub.current_period_end == end
    assert Payment.objects.get(reference=ref_a).state == Payment.State.REFUNDED


def test_pay_now_is_refused_while_a_renewal_is_still_processing(plans, client, org):
    sub = activate(client, org, plans["starter:NGN:month"])
    make_due(sub)
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/charge_authorization", status=503, json={"message": "timeout"})
        services.renew(sub.pk)  # gateway timed out: renewal stays pending
    renewal = Payment.objects.get(purpose="renewal", state="pending")
    Subscription.objects.filter(pk=sub.pk).update(status=Status.PAST_DUE)
    with responses.RequestsMock() as rsps:
        rsps.get(f"{PS}/transaction/verify/{renewal.reference}", json=paystack_txn(renewal.reference, 1_000_000, status="ongoing"))
        resp = client.post(f"/api/billing/{org.id}/pay-now/", {}, format="json")
    assert resp.status_code == 409
    assert Payment.objects.filter(purpose="renewal").count() == 1


def test_same_gateway_transaction_cannot_be_recorded_twice(plans, org):
    price = plans["starter:NGN:month"]
    common = {"organization": org, "price": price, "purpose": "checkout", "gateway": "paystack", "amount": 1, "currency": "NGN"}
    Payment.objects.create(gateway_transaction_id="555", **common)
    Payment.objects.create(**common)  # blank IDs are fine
    Payment.objects.create(**common)
    with pytest.raises(IntegrityError):
        Payment.objects.create(gateway_transaction_id="555", **common)
