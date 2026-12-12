from django.shortcuts import get_object_or_404
from rest_framework.exceptions import PermissionDenied

from .models import Membership, Role


class OrgScopedMixin:
    """For views under ``<uuid:org_id>/``: loads ``self.org`` and ``self.membership``.

    Set ``required_role`` (or ``role_by_method``) to restrict who may call the view.
    """

    required_role = Role.MEMBER
    role_by_method = {}

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        self.membership = get_object_or_404(
            Membership.objects.select_related("organization"),
            organization_id=kwargs["org_id"],
            user=request.user,
        )
        self.org = self.membership.organization
        needed = self.role_by_method.get(request.method, self.required_role)
        if not self.membership.has_role(needed):
            raise PermissionDenied(f"You need the {needed} role for this action.")
