import secrets
import uuid

from django.db import models
from django.utils import timezone

from apps.orgs.models import Organization

from . import crypto


class Interval(models.TextChoices):
    MONTH = "month", "Monthly"
    YEAR = "year", "Yearly"


class Plan(models.Model):
    """What a customer can buy, e.g. Starter, Growth, Business."""

    code = models.SlugField(max_length=50, unique=True)
    name = models.CharField(max_length=80)
    description = models.CharField(max_length=255, blank=True)
    features = models.JSONField(default=list, blank=True, help_text="Bullet points shown on the pricing page.")
    limits = models.JSONField(
        default=dict, blank=True, help_text='Feature flags and quotas, e.g. {"seats": 5, "api": true}.'
    )
    is_active = models.BooleanField(default=True)
    is_default_trial = models.BooleanField(default=False, help_text="New organisations start a trial on this plan.")
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ("sort_order", "id")

    def __str__(self):
        return self.name


class Price(models.Model):
    """A plan's price in one currency and interval. Amounts are in minor units (kobo, cents)."""

    plan = models.ForeignKey(Plan, on_delete=models.CASCADE, related_name="prices")
    currency = models.CharField(max_length=3, default="NGN")
    interval = models.CharField(max_length=5, choices=Interval.choices, default=Interval.MONTH)
    amount = models.PositiveIntegerField(help_text="Minor units: 1500000 = ₦15,000.00")
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("plan__sort_order", "currency", "interval")
        constraints = [
            models.UniqueConstraint(fields=["plan", "currency", "interval"], name="unique_plan_price")
        ]

    def __str__(self):
        return f"{self.plan.name} {self.currency} {self.amount / 100:,.2f}/{self.interval}"


class Status(models.TextChoices):
    TRIALING = "trialing", "Trialing"
    ACTIVE = "active", "Active"
    PAST_DUE = "past_due", "Past due"
    CANCELLED = "cancelled", "Cancelled"
    EXPIRED = "expired", "Expired"


class Subscription(models.Model):
    """One per organisation. Renewals are charged by this app, not by the gateway.

    Charging saved cards ourselves (merchant-initiated) means we control the
    retry schedule and reminders, and both Paystack and Flutterwave work the same way.
    """

    organization = models.OneToOneField(Organization, on_delete=models.CASCADE, related_name="subscription")
    price = models.ForeignKey(Price, on_delete=models.PROTECT, related_name="subscriptions")
    pending_price = models.ForeignKey(
        Price, null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
        help_text="Plan change that takes effect at the next renewal.",
    )
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.TRIALING)
    gateway = models.CharField(max_length=20, blank=True)
    current_period_start = models.DateTimeField(default=timezone.now)
    current_period_end = models.DateTimeField()
    cancel_at_period_end = models.BooleanField(default=False)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    # Saved payment method (token is encrypted; see crypto.py).
    _auth_token = models.TextField(db_column="auth_token", blank=True)
    customer_email = models.EmailField(blank=True)
    card_last4 = models.CharField(max_length=4, blank=True)
    card_brand = models.CharField(max_length=20, blank=True)
    card_exp = models.CharField(max_length=7, blank=True, help_text="MM/YYYY")

    # Dunning
    retry_count = models.PositiveSmallIntegerField(default=0)
    next_retry_at = models.DateTimeField(null=True, blank=True)
    reminder_sent_for = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=["status", "current_period_end"])]

    def __str__(self):
        return f"{self.organization} - {self.price.plan.name} ({self.status})"

    @property
    def auth_token(self):
        return crypto.decrypt(self._auth_token)

    @auth_token.setter
    def auth_token(self, value):
        self._auth_token = crypto.encrypt(value)

    @property
    def has_payment_method(self):
        return bool(self._auth_token)

    @property
    def is_usable(self):
        """True while the customer should have access to paid features."""
        if self.status in (Status.ACTIVE, Status.PAST_DUE):
            return True
        if self.status in (Status.TRIALING, Status.CANCELLED):
            return self.current_period_end > timezone.now()
        return False


def new_reference():
    return f"kvl_{secrets.token_hex(10)}"


class Payment(models.Model):
    class Purpose(models.TextChoices):
        CHECKOUT = "checkout", "New subscription"
        RENEWAL = "renewal", "Renewal"
        CARD_UPDATE = "card_update", "Card update"

    class State(models.TextChoices):
        PENDING = "pending", "Pending"
        SUCCESS = "success", "Successful"
        FAILED = "failed", "Failed"
        REFUNDED = "refunded", "Refunded"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reference = models.CharField(max_length=64, unique=True, default=new_reference)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="payments")
    subscription = models.ForeignKey(Subscription, null=True, blank=True, on_delete=models.SET_NULL, related_name="payments")
    price = models.ForeignKey(Price, on_delete=models.PROTECT, related_name="+")
    purpose = models.CharField(max_length=12, choices=Purpose.choices)
    gateway = models.CharField(max_length=20)
    gateway_transaction_id = models.CharField(max_length=64, blank=True)
    checkout_url = models.URLField(max_length=500, blank=True)
    amount = models.PositiveIntegerField()
    currency = models.CharField(max_length=3)
    state = models.CharField(max_length=10, choices=State.choices, default=State.PENDING)
    failure_reason = models.CharField(max_length=255, blank=True)
    raw = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    # Reconciliation bookkeeping.
    last_checked_at = models.DateTimeField(null=True, blank=True)
    reconcile_checks = models.PositiveSmallIntegerField(default=0)
    needs_review = models.BooleanField(default=False, db_index=True)
    review_note = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [models.Index(fields=["state", "created_at"])]
        constraints = [
            # The same gateway transaction can never be recorded against two payments.
            models.UniqueConstraint(
                fields=["gateway", "gateway_transaction_id"],
                condition=~models.Q(gateway_transaction_id=""),
                name="unique_gateway_transaction",
            )
        ]

    def __str__(self):
        return f"{self.reference} {self.currency} {self.amount / 100:,.2f} {self.state}"


class WebhookEvent(models.Model):
    """Every webhook received, so duplicates are ignored and failures can be replayed."""

    gateway = models.CharField(max_length=20)
    event_id = models.CharField(max_length=128)
    event_type = models.CharField(max_length=64, blank=True)
    payload = models.JSONField()
    received_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(null=True, blank=True)
    error = models.TextField(blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["gateway", "event_id"], name="unique_webhook_event")]


class ReconciliationRun(models.Model):
    """One pass of the reconciler over pending and recently failed payments."""

    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    triggered_by = models.CharField(max_length=40, default="schedule")
    checked = models.PositiveIntegerField(default=0)
    corrected = models.PositiveIntegerField(default=0)
    still_pending = models.PositiveIntegerField(default=0)
    flagged = models.PositiveIntegerField(default=0)
    errors = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ("-started_at",)

    def __str__(self):
        return f"Reconciliation {self.started_at:%Y-%m-%d %H:%M} ({self.corrected} corrected)"


class ReconciliationItem(models.Model):
    """A payment the reconciler changed, flagged or could not check."""

    class Outcome(models.TextChoices):
        CONFIRMED = "confirmed", "Confirmed paid"
        FAILED = "failed", "Marked failed"
        EXPIRED = "expired", "Checkout expired"
        LATE_SUCCESS = "late_success", "Paid after being marked failed"
        REFUNDED = "refunded", "Card check refunded"
        FLAGGED = "flagged", "Needs review"
        ERROR = "error", "Gateway error"

    run = models.ForeignKey(ReconciliationRun, on_delete=models.CASCADE, related_name="items")
    payment = models.ForeignKey(Payment, on_delete=models.CASCADE, related_name="reconciliation_items")
    outcome = models.CharField(max_length=20, choices=Outcome.choices)
    state_before = models.CharField(max_length=10)
    state_after = models.CharField(max_length=10)
    gateway_status = models.CharField(max_length=20, blank=True)
    message = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)


class GatewaySetting(models.Model):
    """Staff-managed routing for one payment gateway. Keys stay in the environment."""

    class Scope(models.TextChoices):
        LOCAL = "local", "Local"
        INTERNATIONAL = "international", "International"
        BOTH = "both", "Local and international"

    name = models.CharField(max_length=20, unique=True)
    enabled = models.BooleanField(default=False)
    scope = models.CharField(max_length=13, choices=Scope.choices, default=Scope.BOTH)
    priority = models.PositiveSmallIntegerField(default=100, help_text="Lower numbers are tried first.")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("priority", "name")

    def __str__(self):
        return f"{self.name} ({self.scope})"
