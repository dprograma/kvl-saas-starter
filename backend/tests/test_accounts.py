import pytest
from django.core import mail

from apps.accounts.models import User
from apps.accounts.tokens import make_reset_token, make_verify_token

pytestmark = pytest.mark.django_db


def test_register_creates_user_org_and_tokens(anon):
    resp = anon.post(
        "/api/auth/register/",
        {"email": "Tunde@Example.com", "password": "S3cure-pass-123", "full_name": "Tunde", "organization_name": "Tunde Foods"},
        format="json",
    )
    assert resp.status_code == 201, resp.data
    assert resp.data["access"] and resp.data["refresh"]
    user = User.objects.get(email="tunde@example.com")
    assert user.memberships.get().role == "owner"
    assert user.memberships.get().organization.name == "Tunde Foods"
    assert "Confirm your email" in mail.outbox[0].subject


def test_register_rejects_duplicate_and_weak_password(anon, user):
    resp = anon.post("/api/auth/register/", {"email": "ada@example.com", "password": "S3cure-pass-123"}, format="json")
    assert resp.status_code == 400
    assert "email" in resp.data["error"]["fields"]
    resp = anon.post("/api/auth/register/", {"email": "new@example.com", "password": "123"}, format="json")
    assert resp.status_code == 400


def test_login_and_me(anon, user):
    resp = anon.post("/api/auth/login/", {"email": "ADA@example.com", "password": "S3cure-pass-123"}, format="json")
    assert resp.status_code == 200
    anon.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['access']}")
    me = anon.get("/api/auth/me/")
    assert me.data["email"] == "ada@example.com"


def test_login_wrong_password(anon, user):
    resp = anon.post("/api/auth/login/", {"email": "ada@example.com", "password": "nope"}, format="json")
    assert resp.status_code == 400


def test_verify_email(anon, user):
    resp = anon.post("/api/auth/verify-email/", {"token": make_verify_token(user)}, format="json")
    assert resp.status_code == 200
    user.refresh_from_db()
    assert user.email_verified
    assert anon.post("/api/auth/verify-email/", {"token": "bad"}, format="json").status_code == 400


def test_password_reset_flow(anon, user):
    assert anon.post("/api/auth/password/reset/", {"email": "ada@example.com"}, format="json").status_code == 200
    assert len(mail.outbox) == 1
    # Unknown emails get the same answer and no email.
    assert anon.post("/api/auth/password/reset/", {"email": "nobody@example.com"}, format="json").status_code == 200
    assert len(mail.outbox) == 1
    token = make_reset_token(user)
    resp = anon.post("/api/auth/password/reset/confirm/", {"token": token, "password": "N3w-strong-pass!"}, format="json")
    assert resp.status_code == 200
    user.refresh_from_db()
    assert user.check_password("N3w-strong-pass!")
    # A used token no longer works because the password hash changed.
    resp = anon.post("/api/auth/password/reset/confirm/", {"token": token, "password": "Another-pass-99"}, format="json")
    assert resp.status_code == 400


def test_logout_blacklists_refresh(anon, user):
    tokens = anon.post("/api/auth/login/", {"email": "ada@example.com", "password": "S3cure-pass-123"}, format="json").data
    anon.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
    assert anon.post("/api/auth/logout/", {"refresh": tokens["refresh"]}, format="json").status_code == 204
    assert anon.post("/api/auth/refresh/", {"refresh": tokens["refresh"]}, format="json").status_code == 401


def test_google_login_creates_account(anon, settings):
    import responses

    settings.GOOGLE_CLIENT_ID = "client-123"
    with responses.RequestsMock() as rsps:
        rsps.get(
            "https://oauth2.googleapis.com/tokeninfo",
            json={"aud": "client-123", "iss": "https://accounts.google.com", "email": "g@example.com",
                  "email_verified": "true", "name": "Gbenga"},
        )
        resp = anon.post("/api/auth/google/", {"token": "abc"}, format="json")
    assert resp.status_code == 200, resp.data
    assert resp.data["created"] is True
    user = User.objects.get(email="g@example.com")
    assert user.email_verified and not user.has_usable_password()
    assert user.memberships.count() == 1
