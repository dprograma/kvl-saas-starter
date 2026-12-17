from rest_framework import serializers

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.billing.models import (
    Payment,
    Plan,
    Price,
    ReconciliationItem,
    ReconciliationRun,
    Subscription,
    WebhookEvent,
)
from apps.orgs.models import Membership, Organization


class PriceSerializer(serializers.ModelSerializer):
    subscribers = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Price
        fields = ("id", "plan", "currency", "interval", "amount", "is_active", "subscribers")
        read_only_fields = ("plan",)


class PlanSerializer(serializers.ModelSerializer):
    prices = serializers.SerializerMethodField()

    class Meta:
        model = Plan
        fields = ("id", "code", "name", "description", "features", "limits", "is_active", "is_default_trial",
                  "sort_order", "prices")

    def get_prices(self, obj):
        return PriceSerializer(obj.prices.all().order_by("currency", "interval"), many=True).data

    def validate_features(self, value):
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise serializers.ValidationError("A list of short sentences.")
        return value

    def validate_limits(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError('An object, e.g. {"seats": 5, "api": true}.')
        return value


def price_label(price):
    return f"{price.plan.name} · {price.currency} {price.amount / 100:,.2f}/{price.interval}" if price else None


class SubscriptionRowSerializer(serializers.ModelSerializer):
    organization = serializers.SerializerMethodField()
    plan = serializers.CharField(source="price.plan.name")
    price = serializers.SerializerMethodField()
    pending_price = serializers.SerializerMethodField()
    has_payment_method = serializers.BooleanField(read_only=True)

    class Meta:
        model = Subscription
        fields = ("id", "organization", "plan", "price", "pending_price", "status", "gateway",
                  "current_period_start", "current_period_end", "cancel_at_period_end", "card_brand",
                  "card_last4", "card_exp", "has_payment_method", "retry_count", "next_retry_at", "created_at")

    def get_organization(self, obj):
        return {"id": str(obj.organization_id), "name": obj.organization.name}

    def get_price(self, obj):
        return {"id": obj.price_id, "label": price_label(obj.price), "currency": obj.price.currency,
                "amount": obj.price.amount, "interval": obj.price.interval}

    def get_pending_price(self, obj):
        return price_label(obj.pending_price)


class PaymentRowSerializer(serializers.ModelSerializer):
    organization = serializers.SerializerMethodField()
    plan = serializers.CharField(source="price.plan.name")

    class Meta:
        model = Payment
        fields = ("id", "reference", "organization", "plan", "purpose", "state", "gateway", "gateway_transaction_id",
                  "amount", "currency", "failure_reason", "needs_review", "review_note", "reconcile_checks",
                  "last_checked_at", "created_at", "paid_at")

    def get_organization(self, obj):
        return {"id": str(obj.organization_id), "name": obj.organization.name}


class ReconciliationItemSerializer(serializers.ModelSerializer):
    reference = serializers.CharField(source="payment.reference")
    payment_id = serializers.UUIDField(source="payment.id")
    organization = serializers.CharField(source="payment.organization.name")

    class Meta:
        model = ReconciliationItem
        fields = ("id", "run", "payment_id", "reference", "organization", "outcome", "state_before", "state_after",
                  "gateway_status", "message", "created_at")


class PaymentDetailSerializer(PaymentRowSerializer):
    raw = serializers.JSONField()
    reconciliation = ReconciliationItemSerializer(source="reconciliation_items", many=True)
    checkout_url = serializers.CharField()

    class Meta(PaymentRowSerializer.Meta):
        fields = PaymentRowSerializer.Meta.fields + ("raw", "reconciliation", "checkout_url")


class ReconciliationRunSerializer(serializers.ModelSerializer):
    class Meta:
        model = ReconciliationRun
        fields = ("id", "started_at", "finished_at", "triggered_by", "checked", "corrected", "still_pending",
                  "flagged", "errors")


class WebhookRowSerializer(serializers.ModelSerializer):
    reference = serializers.SerializerMethodField()

    class Meta:
        model = WebhookEvent
        fields = ("id", "gateway", "event_id", "event_type", "reference", "received_at", "processed_at", "error")

    def get_reference(self, obj):
        data = (obj.payload or {}).get("data") or {}
        return data.get("reference") or data.get("tx_ref") or ""


class WebhookDetailSerializer(WebhookRowSerializer):
    class Meta(WebhookRowSerializer.Meta):
        fields = WebhookRowSerializer.Meta.fields + ("payload",)


class MembershipSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="user.id")
    email = serializers.EmailField(source="user.email")
    full_name = serializers.CharField(source="user.full_name")
    organization_id = serializers.UUIDField(source="organization.id")
    organization_name = serializers.CharField(source="organization.name")

    class Meta:
        model = Membership
        fields = ("id", "user_id", "email", "full_name", "organization_id", "organization_name", "role", "created_at")


class UserRowSerializer(serializers.ModelSerializer):
    organizations = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = User
        fields = ("id", "email", "full_name", "phone", "email_verified", "is_active", "is_staff", "is_superuser",
                  "date_joined", "last_login", "organizations")


class OrganizationRowSerializer(serializers.ModelSerializer):
    members = serializers.IntegerField(read_only=True, default=0)
    plan = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()

    class Meta:
        model = Organization
        fields = ("id", "name", "slug", "billing_email", "created_at", "members", "plan", "status")

    def get_plan(self, obj):
        sub = getattr(obj, "subscription", None)
        return sub.price.plan.name if sub else None

    def get_status(self, obj):
        sub = getattr(obj, "subscription", None)
        return sub.status if sub else None


class AuditRowSerializer(serializers.ModelSerializer):
    organization = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = ("id", "created_at", "actor_label", "action", "organization", "target_type", "target_id", "message",
                  "changes", "metadata", "ip_address")

    def get_organization(self, obj):
        return {"id": str(obj.organization_id), "name": obj.organization.name} if obj.organization_id else None
