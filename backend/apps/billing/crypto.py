"""Encrypt saved card authorisations at rest.

Only the gateway's reusable token is stored (Paystack ``authorization_code`` or
Flutterwave ``card.token``), never card numbers, so the app stays out of PCI scope.
"""
import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


def _fernet():
    key = settings.BILLING_TOKEN_KEY
    if not key:
        if not settings.DEBUG:
            raise ImproperlyConfigured("BILLING_TOKEN_KEY must be set in production.")
        key = base64.urlsafe_b64encode(hashlib.sha256(settings.SECRET_KEY.encode()).digest()).decode()
    return Fernet(key.encode() if isinstance(key, str) else key)


def encrypt(value):
    if not value:
        return ""
    return _fernet().encrypt(value.encode()).decode()


def decrypt(value):
    if not value:
        return ""
    try:
        return _fernet().decrypt(value.encode()).decode()
    except InvalidToken:
        return ""
