from rest_framework import serializers

from .models import Invitation, Membership, Organization, Role


class OrganizationSerializer(serializers.ModelSerializer):
    role = serializers.SerializerMethodField()

    class Meta:
        model = Organization
        fields = ("id", "name", "slug", "billing_email", "created_at", "role")
        read_only_fields = ("id", "slug", "created_at", "role")

    def get_role(self, obj):
        return getattr(obj, "my_role", None)


class MemberSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    full_name = serializers.CharField(source="user.full_name", read_only=True)

    class Meta:
        model = Membership
        fields = ("id", "user_id", "email", "full_name", "role", "created_at")
        read_only_fields = ("id", "user_id", "email", "full_name", "created_at")


class InvitationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Invitation
        fields = ("id", "email", "role", "created_at", "expires_at", "accepted_at")
        read_only_fields = ("id", "created_at", "expires_at", "accepted_at")

    def validate_role(self, value):
        if value == Role.OWNER:
            raise serializers.ValidationError("Invite as admin or member; transfer ownership separately.")
        return value

    def validate_email(self, value):
        return value.lower()


class PublicInvitationSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source="organization.name")

    class Meta:
        model = Invitation
        fields = ("email", "role", "organization_name", "expires_at")
