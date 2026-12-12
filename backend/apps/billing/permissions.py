from rest_framework.permissions import BasePermission

from .services import get_limits


class HasActiveSubscription(BasePermission):
    """Use on org-scoped views (after OrgScopedMixin) that need a paid or trial plan."""

    message = "Your organisation needs an active subscription for this."

    def has_permission(self, request, view):
        sub = getattr(view.org, "subscription", None)
        return bool(sub and sub.is_usable)


def requires_feature(key):
    """Permission class factory: ``permission_classes = [requires_feature("api")]``."""

    class _RequiresFeature(BasePermission):
        message = f"Your plan does not include {key}. Upgrade to use it."

        def has_permission(self, request, view):
            return bool(get_limits(view.org).get(key))

    return _RequiresFeature
