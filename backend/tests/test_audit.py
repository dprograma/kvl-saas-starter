import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.orgs.models import Membership

from .test_billing import activate

pytestmark = pytest.mark.django_db


def test_billing_history_is_visible_to_admins(plans, client, org):
    activate(client, org, plans["growth:NGN:month"])
    client.post(f"/api/billing/{org.id}/cancel/", {}, format="json")
    resp = client.get(f"/api/orgs/{org.id}/audit-logs/")
    assert resp.status_code == 200
    actions = [e["action"] for e in resp.data["results"]]
    assert actions[:3] == ["subscription.cancelled", "subscription.activated", "payment.succeeded"]
    assert "subscription.trial_started" in actions
    activated = next(e for e in resp.data["results"] if e["action"] == "subscription.activated")
    assert activated["actor_label"] == "ada@example.com"
    assert activated["changes"]["status"] == ["trialing", "active"]
    billing_only = client.get(f"/api/orgs/{org.id}/audit-logs/?action=payment.")
    assert {e["action"] for e in billing_only.data["results"]} <= {"payment.started", "payment.succeeded"}


def test_members_cannot_read_the_audit_log(org):
    bob = User.objects.create_user(email="bob@example.com", password="S3cure-pass-123")
    Membership.objects.create(organization=org, user=bob, role="member")
    c = APIClient()
    c.force_authenticate(bob)
    assert c.get(f"/api/orgs/{org.id}/audit-logs/").status_code == 403


def test_role_changes_are_logged(client, org):
    bob = User.objects.create_user(email="bob@example.com", password="S3cure-pass-123")
    member = Membership.objects.create(organization=org, user=bob, role="member")
    client.patch(f"/api/orgs/{org.id}/members/{member.id}/", {"role": "admin"}, format="json")
    entry = AuditLog.objects.get(action="member.role_changed")
    assert entry.changes == {"role": ["member", "admin"]} and entry.message == "bob@example.com"


def test_logins_and_failures_are_logged(user, anon):
    anon.post("/api/auth/login/", {"email": "ada@example.com", "password": "wrong"}, format="json")
    anon.post("/api/auth/login/", {"email": "ada@example.com", "password": "S3cure-pass-123"}, format="json",
              REMOTE_ADDR="10.0.0.9", HTTP_X_FORWARDED_FOR="41.58.1.2, 10.0.0.1")
    failed = AuditLog.objects.get(action="auth.login_failed")
    assert failed.actor is None and failed.metadata["email"] == "ada@example.com"
    ok = AuditLog.objects.get(action="auth.login")
    assert ok.actor == user and ok.ip_address == "41.58.1.2"


def test_entries_cannot_be_edited_or_deleted(org):
    entry = AuditLog.objects.create(actor_label="system", action="test", organization=org)
    entry.message = "changed"
    with pytest.raises(ValueError):
        entry.save()
    with pytest.raises(ValueError):
        entry.delete()


def test_cors_allows_the_idempotency_header(anon, settings):
    resp = anon.options("/api/billing/plans/", HTTP_ORIGIN="http://localhost:3000",
                        HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST", HTTP_ACCESS_CONTROL_REQUEST_HEADERS="idempotency-key")
    assert "idempotency-key" in resp["Access-Control-Allow-Headers"]
