from rest_framework import generics
from rest_framework.pagination import PageNumberPagination

from apps.orgs.models import Role
from apps.orgs.permissions import OrgScopedMixin

from .serializers import AuditLogSerializer


class AuditPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 200


class OrganizationAuditLogView(OrgScopedMixin, generics.ListAPIView):
    """Activity for one organisation, newest first. ?action=billing. filters by prefix."""

    serializer_class = AuditLogSerializer
    required_role = Role.ADMIN
    pagination_class = AuditPagination

    def get_queryset(self):
        qs = self.org.audit_logs.all()
        action = self.request.query_params.get("action")
        if action:
            qs = qs.filter(action__startswith=action)
        return qs
