import json
import logging

from django.db import IntegrityError, transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
from rest_framework import generics
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.idempotency import idempotent
from apps.orgs.models import Role
from apps.orgs.permissions import OrgScopedMixin

from . import services, tasks
from .gateways import GatewayError, get_gateway
from .models import Payment, Plan, Price, Status, WebhookEvent
from .serializers import (
    PaymentSerializer,
    PlanSerializer,
    PriceChoiceSerializer,
    ReferenceSerializer,
    SubscriptionSerializer,
)

logger = logging.getLogger(__name__)


def error(code, message, status=400):
    return Response({"error": {"code": code, "message": message}}, status=status)


class PlanListView(generics.ListAPIView):
    """Public pricing table."""

    authentication_classes = []
    permission_classes = [AllowAny]
    serializer_class = PlanSerializer
    pagination_class = None
    queryset = Plan.objects.filter(is_active=True).prefetch_related("prices")

    def get_serializer_context(self):
        # Only show prices in currencies that an enabled gateway can charge.
        from .routing import payable_currencies

        currencies = Price.objects.filter(is_active=True).values_list("currency", flat=True).distinct()
        return {**super().get_serializer_context(), "currencies": payable_currencies(currencies)}


class SubscriptionView(OrgScopedMixin, APIView):
    def get(self, request, org_id):
        sub = getattr(self.org, "subscription", None)
        return Response({"subscription": SubscriptionSerializer(sub).data if sub else None})


class CheckoutView(OrgScopedMixin, APIView):
    """Start paying for a plan. Returns the gateway's hosted checkout URL."""

    required_role = Role.ADMIN

    @idempotent
    def post(self, request, org_id):
        ser = PriceChoiceSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        sub = getattr(self.org, "subscription", None)
        if sub and sub.status == Status.ACTIVE and sub.has_payment_method:
            return error("already_subscribed", "You already have an active plan. Use change plan instead.", 409)
        try:
            payment, url = services.create_checkout(
                org=self.org, price=ser.validated_data["price_id"], email=self.org.billing_email or request.user.email
            )
        except services.PaymentInProgress as exc:
            return error("payment_in_progress", str(exc), 409)
        except (services.BillingError, GatewayError) as exc:
            return error("checkout", str(exc))
        return Response({"reference": payment.reference, "authorization_url": url}, status=201)


class PayNowView(OrgScopedMixin, APIView):
    """Pay an overdue renewal with a new card."""

    required_role = Role.ADMIN

    @idempotent
    def post(self, request, org_id):
        sub = getattr(self.org, "subscription", None)
        if not sub or sub.status not in (Status.PAST_DUE, Status.EXPIRED):
            return error("nothing_due", "There is nothing to pay right now.")
        try:
            payment, url = services.create_checkout(
                org=self.org, price=sub.pending_price or sub.price,
                email=self.org.billing_email or request.user.email, purpose=Payment.Purpose.RENEWAL,
            )
        except services.PaymentInProgress as exc:
            return error("payment_in_progress", str(exc), 409)
        except (services.BillingError, GatewayError) as exc:
            return error("checkout", str(exc))
        return Response({"reference": payment.reference, "authorization_url": url}, status=201)


class UpdateCardView(OrgScopedMixin, APIView):
    """Save a new card with a small charge that is refunded immediately."""

    required_role = Role.ADMIN

    @idempotent
    def post(self, request, org_id):
        sub = getattr(self.org, "subscription", None)
        if not sub or sub.status != Status.ACTIVE:
            return error("no_subscription", "Start a subscription first.")
        try:
            payment, url = services.create_checkout(
                org=self.org, price=sub.price, email=self.org.billing_email or request.user.email,
                purpose=Payment.Purpose.CARD_UPDATE,
            )
        except services.PaymentInProgress as exc:
            return error("payment_in_progress", str(exc), 409)
        except (services.BillingError, GatewayError) as exc:
            return error("checkout", str(exc))
        return Response({"reference": payment.reference, "authorization_url": url}, status=201)


class VerifyView(OrgScopedMixin, APIView):
    """Called by the frontend after the gateway redirects back."""

    def post(self, request, org_id):
        ser = ReferenceSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        payment = get_object_or_404(Payment, reference=ser.validated_data["reference"], organization=self.org)
        try:
            payment = services.confirm_payment(payment.reference)
        except GatewayError as exc:
            return error("gateway", str(exc), 502)
        sub = getattr(self.org.__class__.objects.get(pk=self.org.pk), "subscription", None)
        return Response({
            "payment": PaymentSerializer(payment).data,
            "subscription": SubscriptionSerializer(sub).data if sub else None,
        })


class ChangePlanView(OrgScopedMixin, APIView):
    required_role = Role.ADMIN

    @idempotent
    def post(self, request, org_id):
        ser = PriceChoiceSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        sub = getattr(self.org, "subscription", None)
        if not sub or sub.status not in (Status.ACTIVE, Status.PAST_DUE) or not sub.has_payment_method:
            return error("checkout_required", "Choose a plan at checkout first.")
        try:
            sub = services.change_plan(sub, ser.validated_data["price_id"])
        except services.BillingError as exc:
            return error("change_plan", str(exc))
        return Response(SubscriptionSerializer(sub).data)


class CancelView(OrgScopedMixin, APIView):
    required_role = Role.OWNER

    @idempotent
    def post(self, request, org_id):
        sub = getattr(self.org, "subscription", None)
        if not sub:
            return error("no_subscription", "There is no subscription to cancel.")
        return Response(SubscriptionSerializer(services.cancel(sub)).data)


class ResumeView(OrgScopedMixin, APIView):
    required_role = Role.OWNER

    @idempotent
    def post(self, request, org_id):
        sub = getattr(self.org, "subscription", None)
        if not sub:
            return error("no_subscription", "There is no subscription to resume.")
        try:
            return Response(SubscriptionSerializer(services.resume(sub)).data)
        except services.BillingError as exc:
            return error("resume", str(exc))


class PaymentListView(OrgScopedMixin, generics.ListAPIView):
    serializer_class = PaymentSerializer
    required_role = Role.ADMIN

    def get_queryset(self):
        return self.org.payments.exclude(state=Payment.State.PENDING).select_related("price__plan")


@csrf_exempt
@require_POST
def webhook(request, gateway_name):
    try:
        gateway = get_gateway(gateway_name)
    except GatewayError:
        return HttpResponse(status=404)
    if not gateway.verify_webhook(request):
        logger.warning("Rejected %s webhook with a bad signature", gateway_name)
        return HttpResponse(status=401)
    try:
        payload = json.loads(request.body)
    except ValueError:
        return HttpResponse(status=400)
    event_id, event_type, reference = gateway.parse_webhook(payload)
    try:
        with transaction.atomic():
            event = WebhookEvent.objects.create(
                gateway=gateway_name, event_id=event_id, event_type=event_type, payload=payload
            )
    except IntegrityError:
        return HttpResponse(status=200)  # duplicate delivery
    if reference and Payment.objects.filter(reference=reference).exists():
        # Answer fast; the gateway retries slow webhooks.
        tasks.confirm_payment.delay(reference, source=f"webhook:{gateway_name}")
    event.processed_at = timezone.now()
    event.save(update_fields=["processed_at"])
    return HttpResponse(status=200)
