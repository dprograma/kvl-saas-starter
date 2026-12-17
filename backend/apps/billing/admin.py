from django.contrib import admin

from . import reconcile, services
from .models import Payment, Plan, Price, ReconciliationItem, ReconciliationRun, Subscription, WebhookEvent


class PriceInline(admin.TabularInline):
    model = Price
    extra = 0


@admin.register(Plan)
class PlanAdmin(admin.ModelAdmin):
    list_display = ("name", "code", "is_active", "is_default_trial", "sort_order")
    prepopulated_fields = {"code": ("name",)}
    inlines = [PriceInline]


@admin.register(Subscription)
class SubscriptionAdmin(admin.ModelAdmin):
    list_display = ("organization", "price", "status", "current_period_end", "cancel_at_period_end", "retry_count")
    list_filter = ("status", "gateway", "cancel_at_period_end")
    search_fields = ("organization__name", "customer_email")
    exclude = ("_auth_token",)
    readonly_fields = ("card_last4", "card_brand", "card_exp", "gateway", "created_at", "updated_at")
    actions = ["charge_now"]

    @admin.action(description="Run renewal now for selected (if due)")
    def charge_now(self, request, queryset):
        for sub in queryset:
            services.renew(sub.pk)


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = ("reference", "organization", "purpose", "state", "currency", "amount", "gateway", "needs_review", "created_at")
    list_filter = ("state", "needs_review", "purpose", "gateway", "currency")
    search_fields = ("reference", "organization__name", "gateway_transaction_id")
    readonly_fields = [f.name for f in Payment._meta.fields]
    actions = ["reverify"]

    @admin.action(description="Re-check selected pending payments with the gateway")
    def reverify(self, request, queryset):
        for payment in queryset.filter(state=Payment.State.PENDING):
            services.confirm_payment(payment.reference)


@admin.register(WebhookEvent)
class WebhookEventAdmin(admin.ModelAdmin):
    list_display = ("gateway", "event_type", "event_id", "received_at", "processed_at")
    list_filter = ("gateway", "event_type")
    search_fields = ("event_id",)


class ReconciliationItemInline(admin.TabularInline):
    model = ReconciliationItem
    extra = 0
    can_delete = False
    fields = ("payment", "outcome", "state_before", "state_after", "gateway_status", "message")
    readonly_fields = fields

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(ReconciliationRun)
class ReconciliationRunAdmin(admin.ModelAdmin):
    list_display = ("started_at", "triggered_by", "checked", "corrected", "still_pending", "flagged", "errors", "finished_at")
    list_filter = ("triggered_by",)
    readonly_fields = [f.name for f in ReconciliationRun._meta.fields]
    inlines = [ReconciliationItemInline]
    actions = ["run_now"]

    def has_add_permission(self, request):
        return False

    @admin.action(description="Run a reconciliation pass now")
    def run_now(self, request, queryset):
        run = reconcile.reconcile_payments(triggered_by=f"admin:{request.user.email}")
        if run is None:
            self.message_user(request, "A reconciliation pass is already running.")
        else:
            self.message_user(request, f"Checked {run.checked}, corrected {run.corrected}, flagged {run.flagged}, errors {run.errors}.")
