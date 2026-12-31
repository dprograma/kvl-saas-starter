from rest_framework import serializers

from .models import Payment, Plan, Price, Subscription


class PriceSerializer(serializers.ModelSerializer):
    class Meta:
        model = Price
        fields = ("id", "currency", "interval", "amount")


class PlanSerializer(serializers.ModelSerializer):
    prices = serializers.SerializerMethodField()

    class Meta:
        model = Plan
        fields = ("code", "name", "description", "features", "limits", "prices")

    def get_prices(self, obj):
        currencies = self.context.get("currencies")
        prices = [p for p in obj.prices.all() if p.is_active and (currencies is None or p.currency in currencies)]
        return PriceSerializer(prices, many=True).data


class SubscriptionSerializer(serializers.ModelSerializer):
    plan = serializers.SerializerMethodField()
    price = PriceSerializer()
    pending_price = PriceSerializer(allow_null=True)
    pending_plan = serializers.SerializerMethodField()
    is_usable = serializers.BooleanField(read_only=True)
    has_payment_method = serializers.BooleanField(read_only=True)

    class Meta:
        model = Subscription
        fields = (
            "status", "plan", "price", "pending_plan", "pending_price", "gateway",
            "current_period_start", "current_period_end", "cancel_at_period_end",
            "card_last4", "card_brand", "card_exp", "has_payment_method",
            "retry_count", "next_retry_at", "is_usable",
        )

    def get_plan(self, obj):
        return {"code": obj.price.plan.code, "name": obj.price.plan.name, "limits": obj.price.plan.limits}

    def get_pending_plan(self, obj):
        p = obj.pending_price
        return {"code": p.plan.code, "name": p.plan.name} if p else None


class PaymentSerializer(serializers.ModelSerializer):
    plan_name = serializers.CharField(source="price.plan.name")
    interval = serializers.CharField(source="price.interval")

    class Meta:
        model = Payment
        fields = (
            "id", "reference", "purpose", "state", "amount", "currency", "plan_name",
            "interval", "gateway", "failure_reason", "created_at", "paid_at",
        )


class PriceChoiceSerializer(serializers.Serializer):
    price_id = serializers.PrimaryKeyRelatedField(queryset=Price.objects.filter(is_active=True, plan__is_active=True))


class ReferenceSerializer(serializers.Serializer):
    reference = serializers.CharField(max_length=64)
