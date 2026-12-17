from rest_framework.permissions import BasePermission


class IsStaff(BasePermission):
    """People who run the platform (User.is_staff), not customers."""

    message = "Staff access only."

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.is_staff)


class IsSuperuser(IsStaff):
    """For actions that move money or change who is staff."""

    message = "Only a superuser can do this."

    def has_permission(self, request, view):
        return super().has_permission(request, view) and request.user.is_superuser
