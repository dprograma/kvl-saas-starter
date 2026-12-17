from django.db import transaction
from django.db.models import OuterRef, Subquery
from django.shortcuts import get_object_or_404
from rest_framework import generics, status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit import services as audit

from .models import Invitation, Membership, Organization, Role
from .permissions import OrgScopedMixin
from .serializers import (
    InvitationSerializer,
    MemberSerializer,
    OrganizationSerializer,
    PublicInvitationSerializer,
)
from .services import InvitationError, accept_invitation, create_organization, send_invitation


class OrganizationListCreateView(generics.ListCreateAPIView):
    serializer_class = OrganizationSerializer

    def get_queryset(self):
        mine = Membership.objects.filter(organization=OuterRef("pk"), user=self.request.user)
        return (
            Organization.objects.filter(memberships__user=self.request.user)
            .annotate(my_role=Subquery(mine.values("role")[:1]))
            .order_by("name")
        )

    def perform_create(self, serializer):
        org = create_organization(owner=self.request.user, name=serializer.validated_data["name"])
        org.my_role = Role.OWNER
        serializer.instance = org


class OrganizationDetailView(OrgScopedMixin, APIView):
    role_by_method = {"PATCH": Role.ADMIN, "DELETE": Role.OWNER}

    def get(self, request, org_id):
        self.org.my_role = self.membership.role
        return Response(OrganizationSerializer(self.org).data)

    def patch(self, request, org_id):
        ser = OrganizationSerializer(self.org, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        before = audit.snapshot(self.org, ("name", "billing_email"))
        ser.save()
        audit.record("org.updated", organization=self.org, target=self.org,
                     changes=audit.diff(self.org, before, ("name", "billing_email")))
        self.org.my_role = self.membership.role
        return Response(OrganizationSerializer(self.org).data)

    def delete(self, request, org_id):
        audit.record("org.deleted", target=self.org, message=self.org.name)
        self.org.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MemberListView(OrgScopedMixin, generics.ListAPIView):
    serializer_class = MemberSerializer

    def get_queryset(self):
        return self.org.memberships.select_related("user").order_by("created_at")


class MemberDetailView(OrgScopedMixin, APIView):
    required_role = Role.ADMIN

    def _get(self, member_id):
        return get_object_or_404(self.org.memberships, pk=member_id)

    def patch(self, request, org_id, member_id):
        member = self._get(member_id)
        role = request.data.get("role")
        if role not in Role.values:
            raise ValidationError({"role": "Choose owner, admin or member."})
        if (role == Role.OWNER or member.role == Role.OWNER) and self.membership.role != Role.OWNER:
            raise ValidationError({"role": "Only an owner can grant or remove the owner role."})
        if member.role == Role.OWNER and role != Role.OWNER and self._owner_count() == 1:
            raise ValidationError({"role": "An organisation needs at least one owner."})
        old_role = member.role
        member.role = role
        member.save(update_fields=["role"])
        audit.record("member.role_changed", organization=self.org, target=member,
                     message=member.user.email, changes={"role": [old_role, role]})
        return Response(MemberSerializer(member).data)

    def delete(self, request, org_id, member_id):
        member = self._get(member_id)
        if member.role == Role.OWNER and (self.membership.role != Role.OWNER or self._owner_count() == 1):
            raise ValidationError({"member": "You can't remove this owner."})
        audit.record("member.removed", organization=self.org, target=member, message=member.user.email,
                     metadata={"role": member.role})
        member.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _owner_count(self):
        return self.org.memberships.filter(role=Role.OWNER).count()


class LeaveOrganizationView(OrgScopedMixin, APIView):
    def post(self, request, org_id):
        if self.membership.role == Role.OWNER and self.org.memberships.filter(role=Role.OWNER).count() == 1:
            raise ValidationError({"member": "Make someone else an owner before you leave."})
        audit.record("member.left", organization=self.org, target=self.membership, message=request.user.email)
        self.membership.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class InvitationListCreateView(OrgScopedMixin, generics.ListCreateAPIView):
    serializer_class = InvitationSerializer
    required_role = Role.ADMIN

    def get_queryset(self):
        return self.org.invitations.filter(accepted_at__isnull=True).order_by("-created_at")

    def perform_create(self, serializer):
        email = serializer.validated_data["email"]
        if Membership.objects.filter(organization=self.org, user__email=email).exists():
            raise ValidationError({"email": "This person is already a member."})
        with transaction.atomic():
            self.org.invitations.filter(email=email, accepted_at__isnull=True).delete()
            invitation = serializer.save(organization=self.org, invited_by=self.request.user)
            audit.record("invitation.sent", organization=self.org, target=invitation, message=email,
                         metadata={"role": invitation.role})
        send_invitation(invitation)


class InvitationRevokeView(OrgScopedMixin, APIView):
    required_role = Role.ADMIN

    def delete(self, request, org_id, invitation_id):
        invitation = get_object_or_404(self.org.invitations, pk=invitation_id, accepted_at__isnull=True)
        audit.record("invitation.revoked", organization=self.org, target=invitation, message=invitation.email)
        invitation.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class InvitationLookupView(APIView):
    """Public: show who invited you before you sign up or log in."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, token):
        invitation = get_object_or_404(Invitation.objects.select_related("organization"), token=token)
        if not invitation.is_pending:
            return Response({"error": {"code": "expired", "message": "This invitation has expired."}}, status=410)
        return Response(PublicInvitationSerializer(invitation).data)


class InvitationAcceptView(APIView):
    def post(self, request, token):
        invitation = get_object_or_404(Invitation, token=token)
        try:
            membership = accept_invitation(invitation, request.user)
        except InvitationError as exc:
            return Response({"error": {"code": "invitation", "message": str(exc)}}, status=400)
        audit.record("invitation.accepted", organization=membership.organization, target=membership,
                     message=request.user.email, metadata={"role": membership.role})
        return Response({"organization_id": str(membership.organization_id), "role": membership.role})
