from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.core.email import send_templated_email

from .models import Invitation, Membership, Organization, Role


@transaction.atomic
def create_organization(owner, name):
    org = Organization.objects.create(name=name, created_by=owner, billing_email=owner.email)
    Membership.objects.create(organization=org, user=owner, role=Role.OWNER)
    return org


def send_invitation(invitation):
    link = f"{settings.FRONTEND_URL}/invite?token={invitation.token}"
    send_templated_email(
        invitation.email,
        "invitation",
        {"organization": invitation.organization, "inviter": invitation.invited_by, "link": link},
    )


class InvitationError(Exception):
    pass


@transaction.atomic
def accept_invitation(invitation, user):
    if not invitation.is_pending:
        raise InvitationError("This invitation has expired or was already used.")
    if invitation.email.lower() != user.email.lower():
        raise InvitationError("This invitation was sent to a different email address.")
    membership, _ = Membership.objects.get_or_create(
        organization=invitation.organization, user=user, defaults={"role": invitation.role}
    )
    invitation.accepted_at = timezone.now()
    invitation.save(update_fields=["accepted_at"])
    if not user.email_verified:
        # Opening the emailed link proves they own the address.
        user.email_verified = True
        user.save(update_fields=["email_verified"])
    return membership
