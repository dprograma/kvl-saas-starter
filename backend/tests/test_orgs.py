import pytest
from django.core import mail
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.orgs.models import Invitation, Membership

pytestmark = pytest.mark.django_db


def make_client(u):
    c = APIClient()
    c.force_authenticate(u)
    return c


def test_list_and_create_orgs(client, org):
    resp = client.get("/api/orgs/")
    assert [(o["name"], o["role"]) for o in resp.data] == [("Ada Ltd", "owner")]
    resp = client.post("/api/orgs/", {"name": "Second Org"}, format="json")
    assert resp.status_code == 201 and resp.data["role"] == "owner"


def test_outsider_cannot_see_org(org):
    stranger = User.objects.create_user(email="x@example.com", password="S3cure-pass-123")
    assert make_client(stranger).get(f"/api/orgs/{org.id}/").status_code == 404


def test_invite_accept_and_roles(client, org):
    resp = client.post(f"/api/orgs/{org.id}/invitations/", {"email": "Bola@Example.com", "role": "admin"}, format="json")
    assert resp.status_code == 201, resp.data
    assert "invited you to join Ada Ltd" in mail.outbox[-1].body
    invite = Invitation.objects.get()
    bola = User.objects.create_user(email="bola@example.com", password="S3cure-pass-123")
    bc = make_client(bola)
    assert bc.get(f"/api/orgs/invitations/{invite.token}/").data["organization_name"] == "Ada Ltd"
    resp = bc.post(f"/api/orgs/invitations/{invite.token}/accept/")
    assert resp.status_code == 200 and resp.data["role"] == "admin"
    # Admin can't promote to owner; owner can.
    member = Membership.objects.get(user=bola)
    assert bc.patch(f"/api/orgs/{org.id}/members/{member.id}/", {"role": "owner"}, format="json").status_code == 400
    assert client.patch(f"/api/orgs/{org.id}/members/{member.id}/", {"role": "owner"}, format="json").status_code == 200


def test_invitation_for_other_email_is_rejected(client, org):
    client.post(f"/api/orgs/{org.id}/invitations/", {"email": "bola@example.com"}, format="json")
    eve = User.objects.create_user(email="eve@example.com", password="S3cure-pass-123")
    resp = make_client(eve).post(f"/api/orgs/invitations/{Invitation.objects.get().token}/accept/")
    assert resp.status_code == 400


def test_member_cannot_invite(org):
    m = User.objects.create_user(email="m@example.com", password="S3cure-pass-123")
    Membership.objects.create(organization=org, user=m, role="member")
    resp = make_client(m).post(f"/api/orgs/{org.id}/invitations/", {"email": "z@example.com"}, format="json")
    assert resp.status_code == 403


def test_last_owner_cannot_leave(client, org):
    assert client.post(f"/api/orgs/{org.id}/leave/").status_code == 400
