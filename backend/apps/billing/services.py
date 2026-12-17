"""Billing logic: checkout, confirming payments, renewals, retries, plan changes."""
import logging
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.core import idempotency
from apps.core.email import send_templated_email

from .gateways import GatewayError, gateway_for_currency, get_gateway
from .models import Payment, Plan, Price, Status, Subscription
from .periods import days, next_period_end

logger = logging.getLogger(__name__)


class BillingError(Exception):
    pass


SUB_FIELDS = ("status", "price", "pending_price", "current_period_start", "current_period_end",
              "cancel_at_period_end", "retry_count", "next_retry_at")


def _audit_sub(action, sub, before=None, message="", **metadata):
    changes = audit.diff(sub, before, SUB_FIELDS) if before is not None else {}
    audit.record(action, organization=sub.organization, target=sub, message=message, changes=changes, metadata=metadata)


def _audit_payment(action, payment, message="", **metadata):
    audit.record(
        action,
        organization=payment.organization,
        target=payment,
        message=message,
        metadata={"reference": payment.reference, "purpose": payment.purpose, "gateway": payment.gateway,
                  "amount": payment.amount, "currency": payment.currency, **metadata},
    )


# --- Trials ------------------------------------------------------------------

def start_trial(org):
    """Give a new organisation a trial on the default plan, if one is configured."""
    if settings.BILLING_TRIAL_DAYS <= 0 or hasattr(org, "subscription"):
        return None
    plan = Plan.objects.filter(is_default_trial=True, is_active=True).first()
    price = plan and plan.prices.filter(is_active=True, interval="month").order_by("id").first()
    if not price:
        return None
    now = timezone.now()
    sub = Subscription.objects.create(
        organization=org,
        price=price,
        status=Status.TRIALING,
        current_period_start=now,
        current_period_end=now + days(settings.BILLING_TRIAL_DAYS),
    )
    _audit_sub("subscription.trial_started", sub, message=f"{settings.BILLING_TRIAL_DAYS}-day trial on {plan.name}")
    return sub


# --- Checkout ------------------------------------------------------------------

class PaymentInProgress(BillingError):
    """Another payment for this organisation has not settled yet."""


def create_checkout(*, org, price, email, purpose=Payment.Purpose.CHECKOUT):
    """Create a pending Payment and return (payment, hosted checkout URL).

    Only one payment per organisation can be open at a time. Before starting a
    new one, any open payment is checked with its gateway first:
    * paid: it is applied and no new checkout is started;
    * an unfinished checkout for the same plan: its link is handed out again;
    * a renewal charge still processing: the new checkout is refused.
    """
    if not price.is_active or not price.plan.is_active:
        raise BillingError("This plan is not available.")
    try:
        with idempotency.lock(f"checkout:{org.pk}", timeout=60):
            return _create_checkout(org=org, price=price, email=email, purpose=purpose)
    except idempotency.Busy:
        raise PaymentInProgress("A payment is already being started. Please wait a moment.") from None


def _settle_open_payments(org, price, purpose):
    """Check open payments with the gateway. Returns a reusable (payment, url) or None."""
    for open_payment in Payment.objects.filter(organization=org, state=Payment.State.PENDING).order_by("-created_at"):
        payment = confirm_payment(open_payment.reference)
        if payment.state == Payment.State.SUCCESS:
            raise PaymentInProgress("Your earlier payment has just gone through. Refresh to see your plan.")
        if payment.state != Payment.State.PENDING:
            continue
        reusable = (
            payment.purpose == purpose
            and payment.price_id == price.id
            and payment.checkout_url
            and timezone.now() - payment.created_at < timedelta(hours=1)
        )
        if reusable:
            return payment, payment.checkout_url
        if payment.purpose == Payment.Purpose.RENEWAL:
            raise PaymentInProgress("Your renewal payment is still being processed. Please try again in a few minutes.")
    return None


def _create_checkout(*, org, price, email, purpose):
    reused = _settle_open_payments(org, price, purpose)
    if reused:
        return reused
    gateway = gateway_for_currency(price.currency)
    amount = price.amount
    if purpose == Payment.Purpose.CARD_UPDATE:
        amount = card_check_amount(price.currency)
    payment = Payment.objects.create(
        organization=org,
        subscription=getattr(org, "subscription", None),
        price=price,
        purpose=purpose,
        gateway=gateway.name,
        amount=amount,
        currency=price.currency,
    )
    callback = f"{settings.FRONTEND_URL}/billing/callback?reference={payment.reference}"
    url = gateway.initialize(
        reference=payment.reference,
        email=email,
        amount=amount,
        currency=price.currency,
        callback_url=callback,
        metadata={"organization_id": str(org.id), "purpose": purpose, "price_id": price.id},
    )
    payment.checkout_url = url[:500]
    payment.save(update_fields=["checkout_url"])
    _audit_payment("payment.started", payment, message=f"{payment.get_purpose_display()} checkout for {price}")
    return payment, url


def card_check_amount(currency):
    """Small charge used to save a new card; it is refunded straight away."""
    return {"NGN": 10000, "GHS": 100, "KES": 1000, "ZAR": 1000}.get(currency, 100)


# --- Confirming payments (redirect callback, webhook, or renewal) -------------

def confirm_payment(reference):
    """Verify a payment with its gateway and apply it. Safe to call many times.

    The redirect, the webhook and the reconciler can all ask at once. A Redis
    lock lets only one of them call the gateway; the others return the payment
    as it stands. The row lock below is the final guarantee if Redis is down.
    """
    try:
        with idempotency.lock(f"payment:{reference}", timeout=90):
            return _confirm(reference)
    except idempotency.Busy:
        return Payment.objects.get(reference=reference)


def _confirm(reference):
    with transaction.atomic():
        payment = Payment.objects.select_for_update().select_related("price__plan", "organization").get(
            reference=reference
        )
        if payment.state != Payment.State.PENDING:
            return payment
        result = get_gateway(payment.gateway).verify(reference)
        _record_result(payment, result)
    _after_commit_emails(payment)
    return payment


def pending_expired(payment, now=None):
    """Has this payment been waiting longer than the gateway could still complete it?"""
    age = (now or timezone.now()) - payment.created_at
    if payment.purpose == Payment.Purpose.RENEWAL:
        return age > timedelta(minutes=settings.BILLING_RENEWAL_PENDING_MINUTES)
    return age > timedelta(hours=settings.BILLING_CHECKOUT_EXPIRY_HOURS)


def _record_result(payment, result):
    """Apply a gateway result to a payment that is locked by the caller."""
    payment.raw = result.raw
    payment.gateway_transaction_id = result.transaction_id or payment.gateway_transaction_id
    payment.last_checked_at = timezone.now()
    if result.status in ("pending", "not_found"):
        if not pending_expired(payment):
            payment.save(update_fields=["raw", "gateway_transaction_id", "last_checked_at"])
            return
        result.status = "failed"
        result.message = (
            "The gateway has no completed record of this charge."
            if payment.purpose == Payment.Purpose.RENEWAL
            else "Checkout was not completed in time."
        )
    if result.succeeded and (result.amount < payment.amount or result.currency.upper() != payment.currency):
        logger.error("Amount mismatch on %s: got %s %s", payment.reference, result.currency, result.amount)
        result.status, result.message = "failed", "Amount paid does not match the plan price."
    if not result.succeeded:
        payment.state = Payment.State.FAILED
        payment.failure_reason = (result.message or "Payment failed")[:255]
        payment.save(update_fields=["state", "failure_reason", "raw", "gateway_transaction_id", "last_checked_at"])
        _audit_payment("payment.failed", payment, message=payment.failure_reason)
        if payment.purpose == Payment.Purpose.RENEWAL and payment.subscription_id:
            _renewal_failed(Subscription.objects.select_for_update().get(pk=payment.subscription_id), payment)
        return
    payment.state = Payment.State.SUCCESS
    payment.paid_at = timezone.now()
    payment.save(update_fields=["state", "paid_at", "raw", "gateway_transaction_id", "last_checked_at"])
    _audit_payment("payment.succeeded", payment, transaction_id=payment.gateway_transaction_id)
    if is_duplicate(payment):
        refund_duplicate(payment)
        return
    _apply_success(payment, result)


def is_duplicate(payment):
    """Was this period already paid for by another payment that settled after this one started?

    This happens when a customer pays two checkout links, or pays by hand
    while an automatic renewal was still processing. Card checks never count.
    """
    if payment.purpose == Payment.Purpose.CARD_UPDATE:
        return False
    return (
        Payment.objects.filter(
            organization=payment.organization,
            purpose__in=[Payment.Purpose.CHECKOUT, Payment.Purpose.RENEWAL],
            state=Payment.State.SUCCESS,
            paid_at__gte=payment.created_at,
        )
        .exclude(pk=payment.pk)
        .exists()
    )


def refund_duplicate(payment):
    """Give the money back for a duplicate payment; flag it for a person if the refund fails."""
    try:
        get_gateway(payment.gateway).refund(reference=payment.reference, transaction_id=payment.gateway_transaction_id)
    except GatewayError as exc:
        payment.needs_review = True
        payment.review_note = f"Duplicate payment; automatic refund failed: {exc}"[:255]
        payment.save(update_fields=["needs_review", "review_note"])
        _audit_payment("payment.duplicate_flagged", payment, message=payment.review_note)
        return False
    payment.state = Payment.State.REFUNDED
    payment.review_note = "Duplicate payment refunded automatically."
    payment.save(update_fields=["state", "review_note"])
    _audit_payment("payment.duplicate_refunded", payment, message="This period was already paid; refunded in full")
    return True


def refund_card_check(payment):
    """Refund the small charge used to save a card. Returns True when refunded."""
    try:
        get_gateway(payment.gateway).refund(reference=payment.reference, transaction_id=payment.gateway_transaction_id)
    except GatewayError:
        logger.exception("Could not refund card check %s", payment.reference)
        return False
    payment.state = Payment.State.REFUNDED
    payment.save(update_fields=["state"])
    _audit_payment("payment.refunded", payment, message="Card check refunded")
    return True


def _apply_success(payment, result):
    org = payment.organization
    now = timezone.now()
    sub = Subscription.objects.select_for_update().filter(organization=org).first()

    if payment.purpose == Payment.Purpose.CARD_UPDATE:
        if sub:
            _save_card(sub, payment.gateway, result)
            sub.save()
            _audit_sub("subscription.card_updated", sub, message=f"Card ending {sub.card_last4}")
        refund_card_check(payment)
        return

    if sub is None:
        sub = Subscription(organization=org, price=payment.price, current_period_end=now)
    before = audit.snapshot(sub, SUB_FIELDS)

    if payment.purpose == Payment.Purpose.RENEWAL and sub.status in (Status.ACTIVE, Status.PAST_DUE) and sub.retry_count == 0:
        # On-time renewal: keep the billing date anchored.
        start = sub.current_period_end
    else:
        # New subscription, payment after a failed renewal, or re-subscribing.
        start = now
    sub.price = payment.price
    sub.pending_price = None
    sub.status = Status.ACTIVE
    sub.current_period_start = start
    sub.current_period_end = next_period_end(start, payment.price.interval)
    sub.cancel_at_period_end = False
    sub.cancelled_at = None
    sub.retry_count = 0
    sub.next_retry_at = None
    sub.reminder_sent_for = None
    _save_card(sub, payment.gateway, result)
    sub.save()
    action = "subscription.renewed" if payment.purpose == Payment.Purpose.RENEWAL else "subscription.activated"
    _audit_sub(action, sub, before, message=f"{sub.price} until {sub.current_period_end:%Y-%m-%d}",
               payment=payment.reference)
    if payment.subscription_id != sub.id:
        payment.subscription = sub
        payment.save(update_fields=["subscription"])


def _save_card(sub, gateway, result):
    if result.auth_token:
        sub.auth_token = result.auth_token
        sub.gateway = gateway
        sub.card_last4 = result.card_last4
        sub.card_brand = result.card_brand
        sub.card_exp = result.card_exp
        sub.customer_email = result.customer_email or sub.customer_email


def _after_commit_emails(payment):
    if payment.state == Payment.State.SUCCESS and payment.purpose != Payment.Purpose.CARD_UPDATE:
        _email_billing_contacts(payment.organization, "payment_succeeded", {"payment": payment})
    elif payment.state == Payment.State.FAILED and payment.purpose == Payment.Purpose.RENEWAL:
        sub = Subscription.objects.get(organization=payment.organization)
        template = "subscription_expired" if sub.status == Status.EXPIRED else "payment_failed"
        _email_billing_contacts(payment.organization, template, {"payment": payment, "subscription": sub})


# --- Renewals and retries ------------------------------------------------------

def due_subscriptions(now=None):
    now = now or timezone.now()
    on_time = Subscription.objects.filter(status=Status.ACTIVE, current_period_end__lte=now)
    retries = Subscription.objects.filter(status=Status.PAST_DUE, next_retry_at__lte=now)
    ending = Subscription.objects.filter(status__in=[Status.TRIALING, Status.CANCELLED], current_period_end__lte=now)
    return on_time | retries | ending


def renew(subscription_id):
    """Charge one due subscription. Called by the hourly Celery task."""
    try:
        with idempotency.lock(f"renew:{subscription_id}", timeout=120):
            return _renew(subscription_id)
    except idempotency.Busy:
        return None


def _renew(subscription_id):
    with transaction.atomic():
        sub = (
            Subscription.objects.select_for_update(skip_locked=True)
            .select_related("price", "organization")
            .filter(pk=subscription_id)
            .first()
        )
        if sub is None or not due_subscriptions().filter(pk=sub.pk).exists():
            return None
        if sub.status in (Status.TRIALING, Status.CANCELLED) or sub.cancel_at_period_end:
            before = audit.snapshot(sub, SUB_FIELDS)
            sub.status = Status.EXPIRED
            sub.save(update_fields=["status", "updated_at"])
            reason = "Trial ended" if before["status"] == Status.TRIALING else "Cancelled at period end"
            _audit_sub("subscription.expired", sub, before, message=reason)
            transaction.on_commit(
                lambda: _email_billing_contacts(sub.organization, "subscription_expired", {"subscription": sub})
            )
            return None
        if sub.payments.filter(purpose=Payment.Purpose.RENEWAL, state=Payment.State.PENDING).exists():
            return None  # waiting for the gateway to confirm an earlier attempt
        if sub.pending_price_id:
            sub.price = sub.pending_price
            sub.save(update_fields=["price", "updated_at"])
        payment = Payment.objects.create(
            organization=sub.organization,
            subscription=sub,
            price=sub.price,
            purpose=Payment.Purpose.RENEWAL,
            gateway=sub.gateway,
            amount=sub.price.amount,
            currency=sub.price.currency,
        )
        if not sub.has_payment_method:
            payment.state = Payment.State.FAILED
            payment.failure_reason = "No saved card."
            payment.save(update_fields=["state", "failure_reason"])
            _renewal_failed(sub, payment)
        else:
            try:
                result = get_gateway(sub.gateway).charge_saved(
                    auth_token=sub.auth_token,
                    email=sub.customer_email or sub.organization.billing_email,
                    amount=payment.amount,
                    currency=payment.currency,
                    reference=payment.reference,
                )
            except GatewayError as exc:
                # Gateway down: leave the payment pending and let the next run verify it.
                logger.warning("Renewal charge for %s not confirmed: %s", sub.pk, exc)
                return payment
            _record_result(payment, result)
    _after_commit_emails(payment)
    return payment


def _renewal_failed(sub, payment):
    before = audit.snapshot(sub, SUB_FIELDS)
    schedule = settings.BILLING_RETRY_SCHEDULE_DAYS
    sub.retry_count += 1
    if sub.retry_count > len(schedule):
        sub.status = Status.EXPIRED
        sub.next_retry_at = None
    else:
        sub.status = Status.PAST_DUE
        sub.next_retry_at = sub.current_period_end + days(schedule[sub.retry_count - 1])
    sub.save(update_fields=["status", "retry_count", "next_retry_at", "price", "updated_at"])
    action = "subscription.expired" if sub.status == Status.EXPIRED else "subscription.past_due"
    _audit_sub(action, sub, before, message=f"Renewal attempt {sub.retry_count} failed", payment=payment.reference)


def check_pending_renewals(older_than_minutes=30):
    """Re-verify renewal charges the gateway left pending (e.g. a timeout)."""
    cutoff = timezone.now() - timedelta(minutes=older_than_minutes)
    for ref in Payment.objects.filter(
        purpose=Payment.Purpose.RENEWAL, state=Payment.State.PENDING, created_at__lte=cutoff
    ).values_list("reference", flat=True):
        try:
            confirm_payment(ref)
        except GatewayError:
            logger.warning("Still cannot verify %s", ref)


def send_renewal_reminders(now=None):
    now = now or timezone.now()
    window = now + days(settings.BILLING_REMINDER_DAYS_BEFORE)
    subs = Subscription.objects.filter(
        status=Status.ACTIVE, cancel_at_period_end=False, current_period_end__lte=window, current_period_end__gt=now
    ).select_related("organization", "price__plan")
    sent = 0
    for sub in subs:
        if sub.reminder_sent_for == sub.current_period_end:
            continue
        _email_billing_contacts(sub.organization, "renewal_reminder", {"subscription": sub})
        sub.reminder_sent_for = sub.current_period_end
        sub.save(update_fields=["reminder_sent_for"])
        sent += 1
    return sent


def apply_late_success(payment, result):
    """A payment we recorded as failed turned out to be paid. Locked by the caller.

    Returns (applied, note). If the period was already paid by another
    payment, applying it would extend the plan twice, so it is refunded.
    """
    payment.raw = result.raw
    payment.gateway_transaction_id = result.transaction_id or payment.gateway_transaction_id
    payment.state = Payment.State.SUCCESS
    payment.paid_at = timezone.now()
    payment.failure_reason = ""
    payment.save()
    if is_duplicate(payment):
        refunded = refund_duplicate(payment)
        return False, payment.review_note if not refunded else "Duplicate payment refunded"
    payment.save()
    _audit_payment("payment.late_success", payment, message="Gateway shows this payment succeeded")
    _apply_success(payment, result)
    return True, "Applied"


# --- Customer actions ----------------------------------------------------------

def change_plan(sub, price):
    """Switch plan from the next renewal. Returns the subscription."""
    if price.currency != sub.price.currency:
        raise BillingError("Switching currency needs a new checkout.")
    before = audit.snapshot(sub, SUB_FIELDS)
    sub.pending_price = None if price.id == sub.price_id else price
    sub.save(update_fields=["pending_price", "updated_at"])
    _audit_sub("subscription.plan_change_scheduled", sub, before, message=f"Next renewal: {sub.pending_price or sub.price}")
    return sub


def cancel(sub):
    before = audit.snapshot(sub, SUB_FIELDS)
    sub.cancel_at_period_end = True
    sub.cancelled_at = timezone.now()
    sub.save(update_fields=["cancel_at_period_end", "cancelled_at", "updated_at"])
    _audit_sub("subscription.cancelled", sub, before, message=f"Access until {sub.current_period_end:%Y-%m-%d}")
    return sub


def resume(sub):
    if sub.status not in (Status.ACTIVE, Status.PAST_DUE):
        raise BillingError("This subscription has ended; start a new one from checkout.")
    before = audit.snapshot(sub, SUB_FIELDS)
    sub.cancel_at_period_end = False
    sub.cancelled_at = None
    sub.save(update_fields=["cancel_at_period_end", "cancelled_at", "updated_at"])
    _audit_sub("subscription.resumed", sub, before)
    return sub


# --- Entitlements --------------------------------------------------------------

def get_limits(org):
    """Feature flags and quotas for an organisation's current plan ({} when not subscribed)."""
    sub = getattr(org, "subscription", None)
    if not sub or not sub.is_usable:
        return {}
    return sub.price.plan.limits or {}


def has_feature(org, key):
    return bool(get_limits(org).get(key))


# --- Email ------------------------------------------------------------------------

def _email_billing_contacts(org, template, context):
    recipients = {org.billing_email} if org.billing_email else set()
    recipients |= set(org.memberships.filter(role="owner").values_list("user__email", flat=True))
    for email in recipients:
        try:
            send_templated_email(email, template, {"organization": org, **context})
        except Exception:  # never let an email failure undo a payment
            logger.exception("Failed to send %s to %s", template, email)
