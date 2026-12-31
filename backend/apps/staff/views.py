"""Staff console API: everything the platform operator needs, without Django admin.

Every endpoint needs User.is_staff. Actions that move money or change who is
staff need is_superuser. Every change is written to the audit log.
"""
from collections import defaultdict
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.deletion import ProtectedError
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.services import send_password_reset_email, send_verification_email
from apps.audit import services as audit
from apps.audit.models import AuditLog
from apps.billing import reconcile, services
from apps.billing import routing
from apps.billing.gateways import GATEWAYS, GatewayError, get_gateway
from apps.billing.models import (
    GatewaySetting,
    Payment,
    Plan,
    Price,
    ReconciliationItem,
    ReconciliationRun,
    Status,
    Subscription,
    WebhookEvent,
)
from apps.billing.periods import days
from apps.core.idempotency import idempotent
from apps.orgs.models import Organization

from . import serializers as s
from .permissions import IsStaff, IsSuperuser, IsSuperuserToChange


def error(code, message, http_status=400):
    return Response({"error": {"code": code, "message": message}}, status=http_status)


class Pages(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 100


class StaffView(APIView):
    permission_classes = [IsStaff]


class StaffList(generics.ListAPIView):
    permission_classes = [IsStaff]
    pagination_class = Pages

    def param(self, name):
        return (self.request.query_params.get(name) or "").strip()


# --- Overview ---------------------------------------------------------------------

class OverviewView(StaffView):
    def get(self, request):
        now = timezone.now()
        subs = Subscription.objects.select_related("price")
        by_status = dict(subs.values_list("status").annotate(n=Count("id")))
        mrr = defaultdict(int)
        for sub in subs.filter(status__in=[Status.ACTIVE, Status.PAST_DUE]):
            monthly = sub.price.amount if sub.price.interval == "month" else round(sub.price.amount / 12)
            mrr[sub.price.currency] += monthly
        paid = Payment.objects.filter(
            state=Payment.State.SUCCESS, purpose__in=[Payment.Purpose.CHECKOUT, Payment.Purpose.RENEWAL]
        )
        revenue_30d = dict(paid.filter(paid_at__gte=now - timedelta(days=30)).values_list("currency").annotate(t=Sum("amount")))
        last_run = ReconciliationRun.objects.first()
        return Response({
            "organizations": Organization.objects.count(),
            "users": User.objects.count(),
            "new_organizations_30d": Organization.objects.filter(created_at__gte=now - timedelta(days=30)).count(),
            "subscriptions": {k: by_status.get(k, 0) for k in Status.values},
            "trials_ending_7d": subs.filter(status=Status.TRIALING, current_period_end__lte=now + timedelta(days=7),
                                            current_period_end__gt=now).count(),
            "mrr": dict(mrr),
            "revenue_30d": revenue_30d,
            "payments": {
                "needs_review": Payment.objects.filter(needs_review=True).count(),
                "pending_over_30m": Payment.objects.filter(state=Payment.State.PENDING,
                                                           created_at__lte=now - timedelta(minutes=30)).count(),
                "failed_7d": Payment.objects.filter(state=Payment.State.FAILED, created_at__gte=now - timedelta(days=7)).count(),
            },
            "last_reconciliation": s.ReconciliationRunSerializer(last_run).data if last_run else None,
            "recent_payments": s.PaymentRowSerializer(
                Payment.objects.select_related("organization", "price__plan").exclude(state=Payment.State.PENDING)[:8],
                many=True,
            ).data,
        })


# --- Organisations -------------------------------------------------------------------

class OrganizationList(StaffList):
    serializer_class = s.OrganizationRowSerializer

    def get_queryset(self):
        qs = (Organization.objects.select_related("subscription__price__plan")
              .annotate(members=Count("memberships")).order_by("-created_at"))
        if q := self.param("search"):
            qs = qs.filter(Q(name__icontains=q) | Q(slug__icontains=q) | Q(billing_email__icontains=q)
                           | Q(memberships__user__email__icontains=q)).distinct()
        if st := self.param("status"):
            qs = qs.filter(subscription__isnull=True) if st == "none" else qs.filter(subscription__status=st)
        return qs


class OrganizationDetail(StaffView):
    def get(self, request, pk):
        org = get_object_or_404(Organization.objects.annotate(members=Count("memberships")), pk=pk)
        sub = Subscription.objects.select_related("price__plan", "pending_price__plan").filter(organization=org).first()
        return Response({
            "organization": s.OrganizationRowSerializer(org).data,
            "subscription": s.SubscriptionRowSerializer(sub).data if sub else None,
            "members": s.MembershipSerializer(org.memberships.select_related("user", "organization"), many=True).data,
            "payments": s.PaymentRowSerializer(org.payments.select_related("organization", "price__plan")[:20], many=True).data,
            "activity": s.AuditRowSerializer(org.audit_logs.select_related("organization")[:30], many=True).data,
        })

    def patch(self, request, pk):
        org = get_object_or_404(Organization, pk=pk)
        fields = ("name", "billing_email")
        before = audit.snapshot(org, fields)
        ser = s.OrganizationRowSerializer(org, data={k: v for k, v in request.data.items() if k in fields}, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        audit.record("staff.org_updated", organization=org, target=org, changes=audit.diff(org, before, fields))
        return self.get(request, pk)


# --- Users ------------------------------------------------------------------------------

class UserList(StaffList):
    serializer_class = s.UserRowSerializer

    def get_queryset(self):
        qs = User.objects.annotate(organizations=Count("memberships")).order_by("-date_joined")
        if q := self.param("search"):
            qs = qs.filter(Q(email__icontains=q) | Q(full_name__icontains=q) | Q(phone__icontains=q))
        role = self.param("role")
        if role == "staff":
            qs = qs.filter(is_staff=True)
        elif role == "inactive":
            qs = qs.filter(is_active=False)
        elif role == "unverified":
            qs = qs.filter(email_verified=False)
        return qs


class UserDetail(StaffView):
    def get(self, request, pk):
        user = get_object_or_404(User.objects.annotate(organizations=Count("memberships")), pk=pk)
        return Response({
            "user": s.UserRowSerializer(user).data,
            "memberships": s.MembershipSerializer(user.memberships.select_related("user", "organization"), many=True).data,
            "activity": s.AuditRowSerializer(
                AuditLog.objects.filter(Q(actor=user) | Q(target_type="user", target_id=str(user.pk)))
                .select_related("organization")[:30], many=True,
            ).data,
        })

    def patch(self, request, pk):
        user = get_object_or_404(User, pk=pk)
        changes = {}
        if "is_active" in request.data:
            active = bool(request.data["is_active"])
            if user == request.user and not active:
                return error("self", "You can't deactivate your own account.")
            if user.is_superuser and not request.user.is_superuser:
                return error("forbidden", "Only a superuser can change a superuser.", 403)
            changes["is_active"] = [user.is_active, active]
            user.is_active = active
        if "is_staff" in request.data:
            if not request.user.is_superuser:
                return error("forbidden", "Only a superuser can grant or remove staff access.", 403)
            staff = bool(request.data["is_staff"])
            if user == request.user and not staff:
                return error("self", "You can't remove your own staff access.")
            changes["is_staff"] = [user.is_staff, staff]
            user.is_staff = staff
        if "email_verified" in request.data:
            verified = bool(request.data["email_verified"])
            changes["email_verified"] = [user.email_verified, verified]
            user.email_verified = verified
        changes = {k: v for k, v in changes.items() if v[0] != v[1]}
        if changes:
            user.save(update_fields=list(changes))
            audit.record("staff.user_updated", target=user, message=user.email, changes=changes)
        return self.get(request, pk)


class UserAction(StaffView):
    def post(self, request, pk, action):
        user = get_object_or_404(User, pk=pk)
        if action == "send-password-reset":
            send_password_reset_email(user)
        elif action == "resend-verification":
            if user.email_verified:
                return error("verified", "This email is already verified.")
            send_verification_email(user)
        else:
            return error("unknown_action", "Unknown action.", 404)
        audit.record(f"staff.user_{action.replace('-', '_')}", target=user, message=user.email)
        return Response({"done": True})


# --- Subscriptions ------------------------------------------------------------------------

class SubscriptionList(StaffList):
    serializer_class = s.SubscriptionRowSerializer

    def get_queryset(self):
        qs = Subscription.objects.select_related("organization", "price__plan", "pending_price__plan").order_by("current_period_end")
        if st := self.param("status"):
            qs = qs.filter(status=st)
        if plan := self.param("plan"):
            qs = qs.filter(price__plan__code=plan)
        if q := self.param("search"):
            qs = qs.filter(Q(organization__name__icontains=q) | Q(customer_email__icontains=q))
        if self.param("cancelling") == "1":
            qs = qs.filter(cancel_at_period_end=True)
        return qs


class SubscriptionAction(StaffView):
    """POST /subscriptions/{id}/{action}/ with action one of:
    retry-now, extend (days), cancel, resume, end-now, change-plan (price_id).
    """

    @idempotent
    def post(self, request, pk, action):
        sub = get_object_or_404(Subscription.objects.select_related("organization", "price__plan"), pk=pk)
        try:
            result = self._run(request, sub, action)
        except services.BillingError as exc:
            return error(action, str(exc))
        if isinstance(result, Response):
            return result
        sub = Subscription.objects.select_related("organization", "price__plan", "pending_price__plan").get(pk=pk)
        return Response(s.SubscriptionRowSerializer(sub).data)

    def _run(self, request, sub, action):
        reason = str(request.data.get("reason", ""))[:200]
        if action == "retry-now":
            if sub.status not in (Status.ACTIVE, Status.PAST_DUE):
                return error(action, "Only active or past-due subscriptions can be charged.")
            if not sub.has_payment_method:
                return error(action, "This subscription has no saved card.")
            if sub.status == Status.ACTIVE and sub.current_period_end > timezone.now():
                return error(action, f"Not due until {sub.current_period_end:%d %b %Y}.")
            Subscription.objects.filter(pk=sub.pk, status=Status.PAST_DUE).update(next_retry_at=timezone.now())
            audit.record("staff.subscription_charge_requested", organization=sub.organization, target=sub, message=reason)
            payment = services.renew(sub.pk)
            if payment is None:
                return error(action, "Nothing was charged: a payment is already in progress or it is not due.")
            return None
        if action == "extend":
            try:
                extra = int(request.data.get("days", 0))
            except (TypeError, ValueError):
                extra = 0
            if not 1 <= extra <= 365:
                return error(action, "Give a number of days between 1 and 365.")
            with transaction.atomic():
                sub = Subscription.objects.select_for_update().get(pk=sub.pk)
                before = audit.snapshot(sub, services.SUB_FIELDS)
                base = max(sub.current_period_end, timezone.now())
                sub.current_period_end = base + days(extra)
                if sub.status == Status.EXPIRED:
                    sub.status = Status.TRIALING if not sub.has_payment_method else Status.ACTIVE
                sub.save()
                audit.record("staff.subscription_extended", organization=sub.organization, target=sub,
                             message=reason or f"Extended by {extra} days",
                             changes=audit.diff(sub, before, services.SUB_FIELDS), metadata={"days": extra})
            return None
        if action == "cancel":
            services.cancel(sub)
        elif action == "resume":
            services.resume(sub)
        elif action == "end-now":
            with transaction.atomic():
                sub = Subscription.objects.select_for_update().get(pk=sub.pk)
                before = audit.snapshot(sub, services.SUB_FIELDS)
                sub.status = Status.EXPIRED
                sub.current_period_end = timezone.now()
                sub.next_retry_at = None
                sub.save()
                audit.record("staff.subscription_ended", organization=sub.organization, target=sub, message=reason,
                             changes=audit.diff(sub, before, services.SUB_FIELDS))
            return None
        elif action == "change-plan":
            price = get_object_or_404(Price, pk=request.data.get("price_id"), is_active=True)
            if sub.status == Status.TRIALING:
                before = audit.snapshot(sub, services.SUB_FIELDS)
                sub.price = price
                sub.save(update_fields=["price", "updated_at"])
                audit.record("staff.trial_plan_changed", organization=sub.organization, target=sub,
                             changes=audit.diff(sub, before, services.SUB_FIELDS))
            else:
                services.change_plan(sub, price)
        else:
            return error("unknown_action", "Unknown action.", 404)
        if action in ("cancel", "resume", "change-plan"):
            audit.record(f"staff.subscription_{action.replace('-', '_')}", organization=sub.organization, target=sub,
                         message=reason)
        return None


# --- Payments -------------------------------------------------------------------------------

class PaymentList(StaffList):
    serializer_class = s.PaymentRowSerializer

    def get_queryset(self):
        qs = Payment.objects.select_related("organization", "price__plan")
        for name in ("state", "purpose", "gateway", "currency"):
            if value := self.param(name):
                qs = qs.filter(**{name: value})
        if self.param("needs_review") == "1":
            qs = qs.filter(needs_review=True)
        if q := self.param("search"):
            qs = qs.filter(Q(reference__icontains=q) | Q(gateway_transaction_id__icontains=q)
                           | Q(organization__name__icontains=q))
        if org := self.param("organization"):
            qs = qs.filter(organization_id=org)
        return qs


class PaymentDetail(StaffView):
    def get(self, request, pk):
        payment = get_object_or_404(
            Payment.objects.select_related("organization", "price__plan").prefetch_related("reconciliation_items__payment__organization"),
            pk=pk,
        )
        data = s.PaymentDetailSerializer(payment).data
        data["activity"] = s.AuditRowSerializer(
            AuditLog.objects.filter(target_type="payment", target_id=str(payment.pk)).select_related("organization"),
            many=True,
        ).data
        return Response(data)


class PaymentAction(APIView):
    """POST /payments/{id}/{action}/: reverify, resolve-review, refund (superuser)."""

    permission_classes = [IsStaff]

    @idempotent
    def post(self, request, pk, action):
        payment = get_object_or_404(Payment, pk=pk)
        note = str(request.data.get("note", ""))[:200]
        if action == "reverify":
            if payment.state != Payment.State.PENDING:
                return error(action, "Only pending payments can be re-checked. The reconciler re-checks recent failures.")
            try:
                services.confirm_payment(payment.reference)
            except GatewayError as exc:
                return error("gateway", str(exc), 502)
            audit.record("staff.payment_reverified", organization=payment.organization, target=payment, message=note)
        elif action == "resolve-review":
            if not payment.needs_review:
                return error(action, "This payment is not waiting for review.")
            if not note:
                return error(action, "Add a note saying what you did.")
            Payment.objects.filter(pk=pk).update(needs_review=False, review_note=f"Resolved: {note}"[:255])
            audit.record("staff.payment_review_resolved", organization=payment.organization, target=payment, message=note)
        elif action == "refund":
            if not IsSuperuser().has_permission(request, self):
                return error("forbidden", IsSuperuser.message, 403)
            if payment.state != Payment.State.SUCCESS:
                return error(action, "Only successful payments can be refunded.")
            if not note:
                return error(action, "Add a reason for the refund.")
            with transaction.atomic():
                payment = Payment.objects.select_for_update().get(pk=pk)
                if payment.state != Payment.State.SUCCESS:
                    return error(action, "This payment changed while you were looking at it.")
                try:
                    get_gateway(payment.gateway).refund(reference=payment.reference,
                                                        transaction_id=payment.gateway_transaction_id)
                except GatewayError as exc:
                    return error("gateway", str(exc), 502)
                payment.state = Payment.State.REFUNDED
                payment.needs_review = False
                payment.review_note = f"Refunded by staff: {note}"[:255]
                payment.save(update_fields=["state", "needs_review", "review_note"])
                audit.record("staff.payment_refunded", organization=payment.organization, target=payment, message=note,
                             metadata={"amount": payment.amount, "currency": payment.currency})
        else:
            return error("unknown_action", "Unknown action.", 404)
        return Response(s.PaymentRowSerializer(Payment.objects.select_related("organization", "price__plan").get(pk=pk)).data)


# --- Reconciliation ---------------------------------------------------------------------------

class ReconciliationRunList(StaffList):
    serializer_class = s.ReconciliationRunSerializer

    def get_queryset(self):
        qs = ReconciliationRun.objects.all()
        if self.param("with_changes") == "1":
            qs = qs.filter(Q(corrected__gt=0) | Q(flagged__gt=0) | Q(errors__gt=0))
        return qs


class ReconciliationRunDetail(StaffView):
    def get(self, request, pk):
        run = get_object_or_404(ReconciliationRun, pk=pk)
        items = ReconciliationItem.objects.filter(run=run).select_related("payment__organization")
        return Response({"run": s.ReconciliationRunSerializer(run).data,
                         "items": s.ReconciliationItemSerializer(items, many=True).data})


class ReconciliationRunNow(StaffView):
    def post(self, request):
        run = reconcile.reconcile_payments(triggered_by=f"staff:{request.user.email}")
        if run is None:
            return error("busy", "A reconciliation pass is already running.", 409)
        return Response(s.ReconciliationRunSerializer(run).data, status=status.HTTP_201_CREATED)


# --- Webhooks -----------------------------------------------------------------------------------

class WebhookList(StaffList):
    serializer_class = s.WebhookRowSerializer

    def get_queryset(self):
        qs = WebhookEvent.objects.order_by("-received_at")
        if gw := self.param("gateway"):
            qs = qs.filter(gateway=gw)
        if q := self.param("search"):
            qs = qs.filter(Q(event_id__icontains=q) | Q(event_type__icontains=q))
        if self.param("errors") == "1":
            qs = qs.exclude(error="")
        return qs


class WebhookDetail(StaffView):
    def get(self, request, pk):
        return Response(s.WebhookDetailSerializer(get_object_or_404(WebhookEvent, pk=pk)).data)


class WebhookReplay(StaffView):
    """Process a stored webhook again: re-checks its payment with the gateway (safe to repeat)."""

    def post(self, request, pk):
        event = get_object_or_404(WebhookEvent, pk=pk)
        reference = s.WebhookRowSerializer(event).data["reference"]
        payment = Payment.objects.filter(reference=reference).first() if reference else None
        if not payment:
            return error("no_payment", "This webhook is not about one of our payments.")
        try:
            services.confirm_payment(payment.reference)
            WebhookEvent.objects.filter(pk=pk).update(processed_at=timezone.now(), error="")
        except GatewayError as exc:
            WebhookEvent.objects.filter(pk=pk).update(error=str(exc)[:500])
            return error("gateway", str(exc), 502)
        audit.record("staff.webhook_replayed", organization=payment.organization, target=event,
                     metadata={"reference": payment.reference})
        return Response(s.WebhookDetailSerializer(WebhookEvent.objects.get(pk=pk)).data)


# --- Audit log ------------------------------------------------------------------------------------

class AuditList(StaffList):
    serializer_class = s.AuditRowSerializer

    def get_queryset(self):
        qs = AuditLog.objects.select_related("organization")
        if action := self.param("action"):
            qs = qs.filter(action__startswith=action)
        if actor := self.param("actor"):
            qs = qs.filter(actor_label__icontains=actor)
        if org := self.param("organization"):
            qs = qs.filter(organization_id=org)
        if q := self.param("search"):
            qs = qs.filter(Q(message__icontains=q) | Q(target_id__icontains=q) | Q(organization__name__icontains=q))
        return qs


# --- Plans and prices ------------------------------------------------------------------------------

class PlanList(StaffView):
    def get(self, request):
        plans = Plan.objects.prefetch_related("prices").order_by("sort_order", "id")
        data = s.PlanSerializer(plans, many=True).data
        counts = dict(Subscription.objects.exclude(status=Status.EXPIRED).values_list("price").annotate(n=Count("id")))
        for plan in data:
            for price in plan["prices"]:
                price["subscribers"] = counts.get(price["id"], 0)
        return Response(data)

    def post(self, request):
        ser = s.PlanSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        plan = ser.save()
        _only_one_trial_plan(plan)
        audit.record("staff.plan_created", target=plan, message=plan.name)
        return Response(s.PlanSerializer(plan).data, status=status.HTTP_201_CREATED)


def _only_one_trial_plan(plan):
    if plan.is_default_trial:
        Plan.objects.exclude(pk=plan.pk).filter(is_default_trial=True).update(is_default_trial=False)


class PlanDetail(StaffView):
    FIELDS = ("code", "name", "description", "features", "limits", "is_active", "is_default_trial", "sort_order")

    def patch(self, request, pk):
        plan = get_object_or_404(Plan, pk=pk)
        before = audit.snapshot(plan, self.FIELDS)
        ser = s.PlanSerializer(plan, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        plan = ser.save()
        _only_one_trial_plan(plan)
        audit.record("staff.plan_updated", target=plan, message=plan.name, changes=audit.diff(plan, before, self.FIELDS))
        return Response(s.PlanSerializer(plan).data)

    def delete(self, request, pk):
        plan = get_object_or_404(Plan, pk=pk)
        try:
            with transaction.atomic():
                name = plan.name
                plan.delete()
        except ProtectedError:
            return error("in_use", "Customers are on this plan. Deactivate it instead.", 409)
        audit.record("staff.plan_deleted", message=name)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PriceCreate(StaffView):
    def post(self, request, pk):
        plan = get_object_or_404(Plan, pk=pk)
        ser = s.PriceSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        currency = ser.validated_data["currency"].upper()
        interval = ser.validated_data["interval"]
        if plan.prices.filter(currency=currency, interval=interval).exists():
            return error("exists", f"{plan.name} already has a {currency} {interval}ly price. Edit or deactivate it.", 409)
        price = ser.save(plan=plan, currency=currency)
        audit.record("staff.price_created", target=price, message=str(price))
        return Response(s.PriceSerializer(price).data, status=status.HTTP_201_CREATED)


class PriceDetail(StaffView):
    """Prices are mostly immutable: you can switch one on or off, or change the
    amount only while nobody is subscribed to it (so nobody's renewal changes)."""

    def patch(self, request, pk):
        price = get_object_or_404(Price.objects.select_related("plan"), pk=pk)
        before = audit.snapshot(price, ("amount", "is_active"))
        if "amount" in request.data:
            try:
                amount = int(request.data["amount"])
            except (TypeError, ValueError):
                amount = 0
            if amount <= 0:
                return error("amount", "Enter an amount above zero.")
            if amount != price.amount and price.subscriptions.exclude(status=Status.EXPIRED).exists():
                return error("in_use", "Customers pay this price. Add a new price for new customers and deactivate this one.", 409)
            price.amount = amount
        if "is_active" in request.data:
            price.is_active = bool(request.data["is_active"])
        price.save()
        audit.record("staff.price_updated", target=price, message=str(price),
                     changes=audit.diff(price, before, ("amount", "is_active")))
        return Response(s.PriceSerializer(price).data)


class PriceOptions(StaffView):
    """Active prices, for the change-plan picker."""

    def get(self, request):
        prices = Price.objects.filter(is_active=True, plan__is_active=True).select_related("plan")
        return Response([{"id": p.id, "label": s.price_label(p), "currency": p.currency} for p in prices])


# --- Payment gateways ---------------------------------------------------------------------------

def _gateway_overview():
    routing.ensure_settings()
    rows = list(GatewaySetting.objects.all())
    active = dict(
        Subscription.objects.exclude(status=Status.EXPIRED).exclude(gateway="")
        .values_list("gateway").annotate(n=Count("id"))
    )
    gateways = []
    for row in rows:
        cls = GATEWAYS.get(row.name)
        gateways.append({
            "name": row.name,
            "label": cls.label if cls else row.name,
            "installed": cls is not None,
            "enabled": row.enabled,
            "scope": row.scope,
            "priority": row.priority,
            "currencies": list(cls.currencies) if cls else [],
            "configured": bool(cls and cls.is_configured()),
            "missing_settings": cls.missing_settings() if cls else [],
            "active_subscriptions": active.get(row.name, 0),
            "updated_at": row.updated_at,
        })
    currencies = sorted(set(Price.objects.filter(is_active=True, plan__is_active=True).values_list("currency", flat=True)))
    route = [
        {"currency": c, "scope": routing.scope_for(c), "gateway": routing.pick_gateway(c, rows)}
        for c in currencies
    ]
    return {"local_currency": routing.local_currency(), "gateways": gateways, "routing": route}


class GatewayList(StaffView):
    def get(self, request):
        return Response(_gateway_overview())


class GatewayDetail(APIView):
    """Switch a gateway on or off and set its scope and priority. Superusers only."""

    permission_classes = [IsSuperuserToChange]
    FIELDS = ("enabled", "scope", "priority")

    def patch(self, request, name):
        routing.ensure_settings()
        row = get_object_or_404(GatewaySetting, name=name)
        cls = GATEWAYS.get(name)
        before = audit.snapshot(row, self.FIELDS)
        data = request.data
        if "scope" in data:
            if data["scope"] not in GatewaySetting.Scope.values:
                return error("scope", "Choose local, international or both.")
            row.scope = data["scope"]
        if "priority" in data:
            try:
                priority = int(data["priority"])
            except (TypeError, ValueError):
                priority = -1
            if not 0 <= priority <= 1000:
                return error("priority", "Priority must be a whole number from 0 to 1000.")
            row.priority = priority
        if "enabled" in data:
            enabled = data["enabled"] in (True, "true", "1", 1)
            if enabled and not cls:
                return error("not_installed", f"{name} has no adapter installed in this codebase.")
            if enabled and not cls.is_configured():
                missing = ", ".join(cls.missing_settings())
                return error("not_configured", f"Add {missing} to the server's environment and redeploy before switching {cls.label} on.")
            row.enabled = enabled
        row.save()
        changes = audit.diff(row, before, self.FIELDS)
        if changes:
            audit.record("staff.gateway_updated", target=row, message=cls.label if cls else name, changes=changes)
        result = _gateway_overview()
        result["warnings"] = [
            f"No enabled gateway can take {r['currency']} payments, so those prices are hidden from the pricing page."
            for r in result["routing"] if not r["gateway"]
        ]
        return Response(result)
