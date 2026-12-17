import pytest
import responses
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.billing.models import Payment, Plan, Price, ReconciliationRun, Status, Subscription

from .test_billing import PS, activate, paystack_txn

pytestmark = pytest.mark.django_db


@pytest.fixture
def staff(db):
    user = User.objects.create_user(email="ops@kvl.ng", password="S3cure-pass-123", is_staff=True)
    c = APIClient()
    c.force_authenticate(user)
    c.user = user
    return c


@pytest.fixture
def superuser(db):
    user = User.objects.create_superuser(email="boss@kvl.ng", password="S3cure-pass-123")
    c = APIClient()
    c.force_authenticate(user)
    c.user = user
    return c


def test_customers_cannot_use_the_staff_api(client, anon):
    assert client.get("/api/staff/overview/").status_code == 403
    assert anon.get("/api/staff/overview/").status_code == 401


def test_django_admin_is_off_by_default(anon):
    assert anon.get("/django-admin/").status_code == 404
    assert anon.get("/admin/").status_code == 404


def test_overview_counts_mrr_and_revenue(plans, client, org, staff):
    activate(client, org, plans["growth:NGN:month"])
    data = staff.get("/api/staff/overview/").data
    assert data["organizations"] == 1 and data["subscriptions"]["active"] == 1
    assert data["mrr"] == {"NGN": 2_500_000} and data["revenue_30d"] == {"NGN": 2_500_000}
    assert data["recent_payments"][0]["state"] == "success"


def test_lists_search_and_filter(plans, client, org, staff):
    activate(client, org, plans["growth:NGN:month"])
    orgs = staff.get("/api/staff/organizations/?search=ada").data
    assert orgs["count"] == 1 and orgs["results"][0]["plan"] == "Growth" and orgs["results"][0]["members"] == 1
    assert staff.get("/api/staff/organizations/?status=past_due").data["count"] == 0
    assert staff.get("/api/staff/users/?search=ada@").data["results"][0]["organizations"] == 1
    assert staff.get("/api/staff/subscriptions/?status=active").data["count"] == 1
    payments = staff.get("/api/staff/payments/?state=success").data
    assert payments["count"] == 1
    detail = staff.get(f"/api/staff/payments/{payments['results'][0]['id']}/").data
    assert detail["raw"]["status"] == "success"
    org_detail = staff.get(f"/api/staff/organizations/{org.id}/").data
    assert org_detail["subscription"]["status"] == "active" and len(org_detail["members"]) == 1
    assert staff.get("/api/staff/audit-logs/?action=payment.").data["count"] >= 2


def test_extend_trial_is_audited(plans, org, staff):
    sub = org.subscription
    end = sub.current_period_end
    resp = staff.post(f"/api/staff/subscriptions/{sub.id}/extend/", {"days": 7, "reason": "Onboarding call"}, format="json")
    assert resp.status_code == 200
    sub.refresh_from_db()
    assert (sub.current_period_end - end).days == 7
    entry = AuditLog.objects.get(action="staff.subscription_extended")
    assert entry.actor_label == "ops@kvl.ng" and entry.message == "Onboarding call"


def test_end_now_and_change_trial_plan(plans, org, staff):
    sub = org.subscription
    growth = plans["growth:NGN:month"]
    assert staff.post(f"/api/staff/subscriptions/{sub.id}/change-plan/", {"price_id": growth.id}, format="json").status_code == 200
    assert Subscription.objects.get(pk=sub.pk).price == growth
    staff.post(f"/api/staff/subscriptions/{sub.id}/end-now/", {}, format="json")
    assert Subscription.objects.get(pk=sub.pk).status == Status.EXPIRED


def test_retry_now_charges_a_past_due_subscription(plans, client, org, staff):
    sub = activate(client, org, plans["starter:NGN:month"])
    Subscription.objects.filter(pk=sub.pk).update(status=Status.PAST_DUE, retry_count=1,
                                                  next_retry_at=timezone.now() + timezone.timedelta(days=2))
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/transaction/charge_authorization", json=paystack_txn("r", 1_000_000))
        resp = staff.post(f"/api/staff/subscriptions/{sub.id}/retry-now/", {}, format="json")
    assert resp.status_code == 200 and resp.data["status"] == "active"
    assert staff.post(f"/api/staff/subscriptions/{sub.id}/retry-now/", {}, format="json").status_code == 400  # not due


def test_refund_needs_a_superuser_and_a_reason(plans, client, org, staff, superuser):
    activate(client, org, plans["starter:NGN:month"])
    payment = Payment.objects.get(state="success")
    url = f"/api/staff/payments/{payment.id}/refund/"
    assert staff.post(url, {"note": "Asked for it"}, format="json").status_code == 403
    assert superuser.post(url, {}, format="json").status_code == 400
    with responses.RequestsMock() as rsps:
        rsps.post(f"{PS}/refund", json={"status": True, "data": {}})
        resp = superuser.post(url, {"note": "Customer asked within 7 days"}, format="json")
    assert resp.status_code == 200 and resp.data["state"] == "refunded"
    assert AuditLog.objects.filter(action="staff.payment_refunded", actor_label="boss@kvl.ng").exists()


def test_resolve_review_needs_a_note(plans, client, org, staff):
    activate(client, org, plans["starter:NGN:month"])
    payment = Payment.objects.get(state="success")
    Payment.objects.filter(pk=payment.pk).update(needs_review=True, review_note="Duplicate")
    url = f"/api/staff/payments/{payment.id}/resolve-review/"
    assert staff.post(url, {}, format="json").status_code == 400
    assert staff.post(url, {"note": "Refunded on Paystack dashboard"}, format="json").status_code == 200
    assert not Payment.objects.get(pk=payment.pk).needs_review


def test_run_reconciliation_now(staff):
    resp = staff.post("/api/staff/reconciliation/run/", {}, format="json")
    assert resp.status_code == 201 and resp.data["triggered_by"] == "staff:ops@kvl.ng"
    assert staff.get(f"/api/staff/reconciliation/runs/{ReconciliationRun.objects.get().pk}/").data["items"] == []


def test_user_access_rules(user, staff, superuser):
    url = f"/api/staff/users/{user.id}/"
    assert staff.patch(url, {"is_staff": True}, format="json").status_code == 403
    assert staff.patch(url, {"is_active": False}, format="json").status_code == 200
    assert not User.objects.get(pk=user.pk).is_active
    assert superuser.patch(url, {"is_staff": True}, format="json").status_code == 200
    assert staff.patch(f"/api/staff/users/{staff.user.id}/", {"is_active": False}, format="json").status_code == 400
    assert AuditLog.objects.filter(action="staff.user_updated").count() == 2


def test_inactive_users_are_locked_out(user, anon):
    User.objects.filter(pk=user.pk).update(is_active=False)
    resp = anon.post("/api/auth/login/", {"email": "ada@example.com", "password": "S3cure-pass-123"}, format="json")
    assert resp.status_code == 400


def test_plans_and_prices(plans, client, org, staff):
    activate(client, org, plans["starter:NGN:month"])
    resp = staff.post("/api/staff/plans/", {"code": "enterprise", "name": "Enterprise", "features": ["SSO"],
                                            "limits": {"seats": 100}, "sort_order": 9}, format="json")
    assert resp.status_code == 201
    plan_id = resp.data["id"]
    price = staff.post(f"/api/staff/plans/{plan_id}/prices/", {"currency": "ngn", "interval": "month", "amount": 20_000_000}, format="json")
    assert price.status_code == 201 and price.data["currency"] == "NGN"
    dup = staff.post(f"/api/staff/plans/{plan_id}/prices/", {"currency": "NGN", "interval": "month", "amount": 1}, format="json")
    assert dup.status_code == 409
    in_use = plans["starter:NGN:month"]
    assert staff.patch(f"/api/staff/prices/{in_use.id}/", {"amount": 1}, format="json").status_code == 409
    assert staff.patch(f"/api/staff/prices/{in_use.id}/", {"is_active": False}, format="json").status_code == 200
    listed = {p["code"]: p for p in staff.get("/api/staff/plans/").data}
    starter_ngn = next(p for p in listed["starter"]["prices"] if p["id"] == in_use.id)
    assert starter_ngn["subscribers"] == 1 and not starter_ngn["is_active"]
    assert staff.delete(f"/api/staff/plans/{in_use.plan_id}/").status_code == 409
    assert staff.patch(f"/api/staff/plans/{plan_id}/", {"is_default_trial": True}, format="json").status_code == 200
    assert list(Plan.objects.filter(is_default_trial=True).values_list("code", flat=True)) == ["enterprise"]
    assert Price.objects.filter(plan_id=plan_id).count() == 1


def test_seed_plans_never_overwrites_staff_edits(plans):
    from django.core.management import call_command

    Price.objects.filter(pk=plans["starter:NGN:month"].pk).update(amount=1_234_500)
    call_command("seed_plans", stdout=open("/dev/null", "w"))
    assert Price.objects.get(pk=plans["starter:NGN:month"].pk).amount == 1_234_500
