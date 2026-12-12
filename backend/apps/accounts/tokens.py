"""Signed, expiring tokens for email verification and password reset."""
from django.contrib.auth.tokens import default_token_generator
from django.core import signing
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

from .models import User

VERIFY_SALT = "accounts.verify-email"
VERIFY_MAX_AGE = 60 * 60 * 48  # 48 hours


def make_verify_token(user):
    return signing.dumps({"uid": user.pk, "email": user.email}, salt=VERIFY_SALT)


def read_verify_token(token):
    """Return the user for a valid token, or None."""
    try:
        data = signing.loads(token, salt=VERIFY_SALT, max_age=VERIFY_MAX_AGE)
    except signing.BadSignature:
        return None
    return User.objects.filter(pk=data["uid"], email=data["email"]).first()


def make_reset_token(user):
    return f"{urlsafe_base64_encode(force_bytes(user.pk))}.{default_token_generator.make_token(user)}"


def read_reset_token(token):
    try:
        uidb64, raw = token.split(".", 1)
        user = User.objects.get(pk=force_str(urlsafe_base64_decode(uidb64)))
    except (ValueError, User.DoesNotExist):
        return None
    return user if default_token_generator.check_token(user, raw) else None
