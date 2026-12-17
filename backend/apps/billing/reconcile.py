"""Reconciliation: make our payment records match what the gateways say.

Runs every 30 minutes (see config/celery.py). It catches the cases where the
normal flow (redirect back to the app, then webhook) did not finish:

* Pending payments: the customer paid but closed the tab, the webhook was
  lost, or our server was down. We ask the gateway and record the final
  status. Checkouts nobody completed are marked failed once they expire.
* Recently failed payments: re-checked a few times, because a gateway can
  report "not found" or "failed" briefly before it settles. If one turns out
  to be paid, it is applied, or refunded automatically if the period was
  already paid by another payment (flagged for a person if that refund fails).
* Card checks whose automatic refund failed: the refund is retried.

Every correction is stored as a ReconciliationItem on a ReconciliationRun and
in the audit log. Payments are only ever moved to a final state (success,
failed or refunded), never to an in-between one.
"""
import logging
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.audit.context import acting_as
from apps.core import idempotency

from . import services
from .gateways import GatewayError, get_gateway
from .models import Payment, ReconciliationItem, ReconciliationRun

logger = logging.getLogger(__name__)
Outcome = ReconciliationItem.Outcome


def candidates(now=None):
    now = now or timezone.now()
    newest = now - timedelta(minutes=settings.BILLING_RECONCILE_MIN_AGE_MINUTES)
    oldest = now - timedelta(days=settings.BILLING_RECONCILE_LOOKBACK_DAYS)
    recent = Payment.objects.filter(created_at__lte=newest, created_at__gte=oldest)
    pending = recent.filter(state=Payment.State.PENDING)
    # Failed payments that reached the gateway (a renewal with no saved card never did).
    failed = recent.filter(
        state=Payment.State.FAILED, reconcile_checks__lt=settings.BILLING_RECONCILE_FAILED_CHECKS
    ).exclude(failure_reason="No saved card.")
    unrefunded = recent.filter(state=Payment.State.SUCCESS, purpose=Payment.Purpose.CARD_UPDATE)
    return (pending | failed | unrefunded).order_by("created_at")


def reconcile_payments(triggered_by="schedule", now=None):
    """Run one reconciliation pass. Returns the ReconciliationRun, or None if one is already running."""
    try:
        with idempotency.lock("billing:reconcile", timeout=25 * 60), acting_as("reconciler"):
            run = ReconciliationRun.objects.create(triggered_by=triggered_by)
            for payment_id in candidates(now).values_list("pk", flat=True):
                _check(run, payment_id)
            run.finished_at = timezone.now()
            run.save()
            if run.corrected or run.flagged or run.errors:
                logger.info(
                    "Reconciliation %s: %s checked, %s corrected, %s flagged, %s errors",
                    run.pk, run.checked, run.corrected, run.flagged, run.errors,
                )
            return run
    except idempotency.Busy:
        logger.info("Reconciliation already running; skipping this pass")
        return None


def _check(run, payment_id):
    reference = Payment.objects.values_list("reference", flat=True).get(pk=payment_id)
    try:
        with idempotency.lock(f"payment:{reference}", timeout=90):
            outcome = _reconcile_one(run, payment_id)
    except idempotency.Busy:
        return  # the redirect or a webhook is confirming it right now
    except GatewayError as exc:
        run.errors += 1
        payment = Payment.objects.get(pk=payment_id)
        _item(run, payment, Outcome.ERROR, payment.state, message=str(exc))
        Payment.objects.filter(pk=payment_id).update(last_checked_at=timezone.now())
        return
    except Exception:
        logger.exception("Reconciliation crashed on payment %s", reference)
        run.errors += 1
        return
    run.checked += 1
    if outcome in (Outcome.CONFIRMED, Outcome.FAILED, Outcome.EXPIRED, Outcome.LATE_SUCCESS, Outcome.REFUNDED):
        run.corrected += 1
    elif outcome == Outcome.FLAGGED:
        run.flagged += 1
    elif outcome == "pending":
        run.still_pending += 1


def _reconcile_one(run, payment_id):
    with transaction.atomic():
        payment = Payment.objects.select_for_update().select_related("organization", "price").get(pk=payment_id)
        before = payment.state

        if payment.state == Payment.State.SUCCESS and payment.purpose == Payment.Purpose.CARD_UPDATE:
            if services.refund_card_check(payment):
                _item(run, payment, Outcome.REFUNDED, before, message="Retried the card-check refund")
                return Outcome.REFUNDED
            return None

        if payment.state == Payment.State.PENDING:
            result = get_gateway(payment.gateway).verify(payment.reference)
            unfinished = result.status in ("pending", "not_found")
            services._record_result(payment, result)
            if payment.state == Payment.State.PENDING:
                return "pending"
            if payment.state == Payment.State.FAILED:
                outcome = Outcome.EXPIRED if unfinished else Outcome.FAILED
            elif payment.state == Payment.State.REFUNDED:
                outcome = Outcome.REFUNDED  # paid, but the period was already covered
            elif payment.needs_review:
                outcome = Outcome.FLAGGED
            else:
                outcome = Outcome.CONFIRMED
            _item(run, payment, outcome, before, result.status, payment.failure_reason or "Confirmed with the gateway")
            transaction.on_commit(lambda: services._after_commit_emails(payment))
            return outcome

        if payment.state == Payment.State.FAILED:
            Payment.objects.filter(pk=payment.pk).update(
                reconcile_checks=F("reconcile_checks") + 1, last_checked_at=timezone.now()
            )
            result = get_gateway(payment.gateway).verify(payment.reference)
            if not result.succeeded:
                return None
            if result.amount < payment.amount or result.currency.upper() != payment.currency:
                payment.needs_review = True
                payment.review_note = f"Gateway shows a successful but different amount: {result.currency} {result.amount}"
                payment.save(update_fields=["needs_review", "review_note"])
                _item(run, payment, Outcome.FLAGGED, before, result.status, payment.review_note)
                return Outcome.FLAGGED
            applied, note = services.apply_late_success(payment, result)
            if applied:
                outcome = Outcome.LATE_SUCCESS
            else:
                outcome = Outcome.REFUNDED if payment.state == Payment.State.REFUNDED else Outcome.FLAGGED
            _item(run, payment, outcome, before, result.status, note)
            if applied:
                transaction.on_commit(lambda: services._after_commit_emails(payment))
            return outcome
    return None


def _item(run, payment, outcome, before, gateway_status="", message=""):
    ReconciliationItem.objects.create(
        run=run,
        payment=payment,
        outcome=outcome,
        state_before=before,
        state_after=payment.state,
        gateway_status=gateway_status or "",
        message=(message or "")[:255],
    )
