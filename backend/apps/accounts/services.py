from django.conf import settings
from rest_framework_simplejwt.tokens import RefreshToken

from apps.core.email import send_templated_email

from .tokens import make_reset_token, make_verify_token


def issue_tokens(user):
    refresh = RefreshToken.for_user(user)
    return {"access": str(refresh.access_token), "refresh": str(refresh)}


def send_verification_email(user):
    link = f"{settings.FRONTEND_URL}/verify-email?token={make_verify_token(user)}"
    send_templated_email(user.email, "verify_email", {"user": user, "link": link})


def send_password_reset_email(user):
    link = f"{settings.FRONTEND_URL}/reset-password?token={make_reset_token(user)}"
    send_templated_email(user.email, "password_reset", {"user": user, "link": link})
