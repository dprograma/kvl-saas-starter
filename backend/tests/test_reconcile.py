from datetime import timedelta

import pytest
import responses
from django.core.cache import cache
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.billing import reconcile, services
from apps.billing.models import Payment, ReconciliationItem, Status, Subscription
from apps.core import idempotency

from .test_billing import PS, activate, make_due, paystack_txn

pytestmark = pytest.mark.django_db
Outcome = ReconciliationItem.Outcome


def start_checkout(client, org, price):
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/initialize", json={"status": True, "data": {"authorization_url": "u"}})
        ref = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json").data["reference"]
    return Payment.objects.get(reference=ref)


def age(payment, **delta):
    """Pretend the payment was started (and, if paid, paid) this long ago."""
    when = timezone.now() - timedelta(**delta)
    Payment.objects.filter(pk=payment.pk).update(created_at=when)
    Payment.objects.filter(pk=payment.pk, paid_at__isnull=False).update(paid_at=when)


def test_lost_webhook_is_confirmed(plans, client, org):
    price = plans["growth:NGN:month"]
    payment = start_checkout(client, org, price)
    age(payment, minutes=15)
    with responses.RequestsMock() as rsps:
        rsps.get(f"{PS}/transaction/verify/{payment.reference}", json=paystack_txn(payment.reference, price.amount))
        run = reconcile.reconcile_payments()
    payment.refresh_from_db()
    assert payment.state == Payment.State.SUCCESS
    assert Subscription.objects.get(organization=org).status == Status.ACTIVE
    assert run.checked == 1 and run.corrected == 1
    assert run.items.get().outcome == Outcome.CONFIRMED
    entry = AuditLog.objects.get(action="payment.succeeded")
    assert entry.actor_label == "reconciler" and entry.organization == org


def test_too_new_payments_are_left_alone(plans, client, org):
    start_checkout(client, org, plans["growth:NGN:month"])
    with responses.RequestsMock():  # no gateway calls allowed
        run = reconcile.reconcile_payments()
    assert run.checked == 0


def test_unfinished_checkout_stays_pending_then_expires(plans, client, org):
    payment = start_checkout(client, org, plans["growth:NGN:month"])
    age(payment, minutes=30)
    abandoned = paystack_txn(payment.reference, 0, status="abandoned")
    with responses.RequestsMock() as rsps:
        rsps.get(f"{PS}/transaction/verify/{payment.reference}", json=abandoned)
        run = reconcile.reconcile_payments()
    payment.refresh_from_db()
    assert payment.state == Payment.State.PENDING and run.still_pending == 1

    age(payment, hours=25)
    with responses.RequestsMock() as rsps:
        rsps.get(f"{PS}/transaction/verify/{payment.reference}", status=400,
                 json={"status": False, "message": "Transaction reference not found"})
        run = reconcile.reconcile_payments()
    payment.refresh_from_db()
    assert payment.state == Payment.State.FAILED
    assert run.items.get().outcome == Outcome.EXPIRED
    assert Subscription.objects.get(organization=org).status == Status.TRIALING


def test_gateway_outage_changes_nothing(plans, client, org):
    payment = start_checkout(client, org, plans["growth:NGN:month"])
    age(payment, hours=30)
    with responses.RequestsMock() as rsps:
        rsps.get(f"{PS}/transaction/verify/{payment.reference}", status=503, json={"message": "down"})
        run = reconcile.reconcile_payments()
    payment.refresh_from_db()
    assert payment.state == Payment.State.PENDING
    assert run.errors == 1 and run.items.get().outcome == Outcome.ERROR


def test_bad_api_key_never_fails_a_payment(plans, client, org):
    payment = start_checkout(client, org, plans["growth:NGN:month"])
    age(payment, hours=30)
    with responses.RequestsMock() as rsps:
        rsps.get(f"{PS}/transaction/verify/{payment.reference}", status=401, json={"status": False, "message": "Invalid key"})
        reconcile.reconcile_payments()
    payment.refresh_from_db()
    assert payment.state == Payment.State.PENDING


def failed_renewal(client, org, plans):
    sub = activate(client, org, plans["starter:NGN:month"])
    age(Payment.objects.get(purpose="checkout"), hours=1)
    make_due(sub)
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/charge_authorization", json=paystack_txn("r", 1_000_000, status="failed"))
        services.renew(sub.pk)
    payment = Payment.objects.get(purpose="renewal")
    assert payment.state == Payment.State.FAILED
    assert Subscription.objects.get(pk=sub.pk).status == Status.PAST_DUE
    age(payment, minutes=20)
    return sub, payment


def test_failed_payment_that_actually_succeeded_is_applied(plans, client, org):
    sub, payment = failed_renewal(client, org, plans)
    with responses.RequestsMock() as rsps:
        rsps.get(f"{PS}/transaction/verify/{payment.reference}", json=paystack_txn(payment.reference, 1_000_000))
        run = reconcile.reconcile_payments()
    payment.refresh_from_db()
    sub.refresh_from_db()
    assert payment.state == Payment.State.SUCCESS and not payment.needs_review
    assert sub.status == Status.ACTIVE and sub.retry_count == 0
    assert run.items.get().outcome == Outcome.LATE_SUCCESS
    assert AuditLog.objects.filter(action="payment.late_success").exists()


def pay_now_and_confirm(client, org, rsps):
    rsps.post(f"{PS}/transaction/initialize", json={"status": True, "data": {"authorization_url": "https://checkout.paystack.com/n"}})
    ref = client.post(f"/api/billing/{org.id}/pay-now/", {}, format="json").data["reference"]
    rsps.get(f"{PS}/transaction/verify/{ref}", json=paystack_txn(ref, 1_000_000))
    client.post(f"/api/billing/{org.id}/verify/", {"reference": ref}, format="json")


def test_late_success_after_customer_paid_again_is_refunded(plans, client, org):
    sub, payment = failed_renewal(client, org, plans)
    with responses.RequestsMock() as rsps:
        pay_now_and_confirm(client, org, rsps)
    end_after_pay_now = Subscription.objects.get(pk=sub.pk).current_period_end
    with responses.RequestsMock() as rsps:
        rsps.get(f"{PS}/transaction/verify/{payment.reference}", json=paystack_txn(payment.reference, 1_000_000))
        rsps.post(f"{PS}/refund", json={"status": True, "data": {}})
        run = reconcile.reconcile_payments()
    payment.refresh_from_db()
    assert payment.state == Payment.State.REFUNDED and not payment.needs_review
    assert Subscription.objects.get(pk=sub.pk).current_period_end == end_after_pay_now  # not extended twice
    assert run.items.get().outcome == Outcome.REFUNDED
    assert AuditLog.objects.filter(action="payment.duplicate_refunded").exists()


def test_duplicate_whose_refund_fails_is_flagged(plans, client, org):
    sub, payment = failed_renewal(client, org, plans)
    with responses.RequestsMock() as rsps:
        pay_now_and_confirm(client, org, rsps)
    with responses.RequestsMock() as rsps:
        rsps.get(f"{PS}/transaction/verify/{payment.reference}", json=paystack_txn(payment.reference, 1_000_000))
        rsps.post(f"{PS}/refund", status=400, json={"status": False, "message": "Refund not allowed"})
        run = reconcile.reconcile_payments()
    payment.refresh_from_db()
    assert payment.state == Payment.State.SUCCESS and payment.needs_review
    assert run.flagged == 1


def test_failed_payments_are_rechecked_a_limited_number_of_times(plans, client, org, settings):
    settings.BILLING_RECONCILE_FAILED_CHECKS = 2
    _, payment = failed_renewal(client, org, plans)
    for _ in range(3):
        with responses.RequestsMock(assert_all_requests_are_fired=False) as rsps:
            rsps.get(f"{PS}/transaction/verify/{payment.reference}", json=paystack_txn(payment.reference, 1_000_000, status="failed"))
            reconcile.reconcile_payments()
            calls = len(rsps.calls)
    payment.refresh_from_db()
    assert payment.reconcile_checks == 2 and calls == 0


def test_card_check_refund_is_retried(plans, client, org):
    activate(client, org, plans["starter:NGN:month"])
    payment = Payment.objects.create(
        organization=org, price=plans["starter:NGN:month"], purpose=Payment.Purpose.CARD_UPDATE,
        gateway="paystack", amount=10000, currency="NGN", state=Payment.State.SUCCESS, gateway_transaction_id="77",
    )
    age(payment, minutes=20)
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/refund", json={"status": True, "data": {}})
        run = reconcile.reconcile_payments()
    payment.refresh_from_db()
    assert payment.state == Payment.State.REFUNDED and run.corrected == 1


def test_only_one_reconciliation_runs_at_a_time():
    with idempotency.lock("billing:reconcile"):
        assert reconcile.reconcile_payments() is None


def test_confirm_skips_gateway_while_another_worker_confirms(plans, client, org):
    payment = start_checkout(client, org, plans["growth:NGN:month"])
    with idempotency.lock(f"payment:{payment.reference}"), responses.RequestsMock():
        assert services.confirm_payment(payment.reference).state == Payment.State.PENDING
    assert cache.get(f"lock:payment:{payment.reference}") is None


def test_idempotency_key_replays_checkout(plans, client, org):
    price = plans["growth:NGN:month"]
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/initialize", json={"status": True, "data": {"authorization_url": "u"}})
        first = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json", HTTP_IDEMPOTENCY_KEY="k1")
        again = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json", HTTP_IDEMPOTENCY_KEY="k1")
        assert len(rsps.calls) == 1
    assert first.status_code == again.status_code == 201
    assert first.data["reference"] == again.data["reference"]
    assert again["Idempotent-Replayed"] == "true"
    assert Payment.objects.count() == 1
    other = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": plans["starter:NGN:month"].id},
                        format="json", HTTP_IDEMPOTENCY_KEY="k1")
    assert other.status_code == 422


def test_cache_outage_does_not_block_payments(plans, client, org, monkeypatch):
    def broken(*args, **kwargs):
        raise ConnectionError("redis down")

    for name in ("add", "get", "set", "delete"):
        monkeypatch.setattr(cache, name, broken)
    price = plans["growth:NGN:month"]
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/initialize", json={"status": True, "data": {"authorization_url": "u"}})
        resp = client.post(f"/api/billing/{org.id}/checkout/", {"price_id": price.id}, format="json", HTTP_IDEMPOTENCY_KEY="k2")
        assert resp.status_code == 201
        ref = resp.data["reference"]
        rsps.get(f"{PS}/transaction/verify/{ref}", json=paystack_txn(ref, price.amount))
        assert services.confirm_payment(ref).state == Payment.State.SUCCESS
