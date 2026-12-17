from rest_framework import serializers

from .models import AuditLog


class AuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = ("id", "created_at", "actor_label", "action", "target_type", "target_id", "message", "changes", "metadata")
