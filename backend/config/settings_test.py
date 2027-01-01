"""Settings for the test suite: fake gateway keys, eager Celery, console email."""
import os

os.environ.setdefault("DJANGO_DEBUG", "1")
os.environ.setdefault("PAYSTACK_SECRET_KEY", "sk_test_dummy")
os.environ.setdefault("FLUTTERWAVE_SECRET_KEY", "FLWSECK_TEST-dummy")
os.environ.setdefault("FLUTTERWAVE_WEBHOOK_HASH", "test-hash")
os.environ.setdefault("STRIPE_SECRET_KEY", "sk_test_dummy_stripe")
os.environ.setdefault("STRIPE_WEBHOOK_SECRET", "whsec_test")
os.environ.setdefault("CELERY_TASK_ALWAYS_EAGER", "1")
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", "sqlite://:memory:")

from .settings import *  # noqa: E402,F401,F403

PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
STORAGES = {**STORAGES, "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"}}  # noqa: F405
BILLING_TOKEN_KEY = "dGVzdC1rZXktZm9yLXRoZS10ZXN0LXN1aXRlLW9ubHk="  # 32 bytes, tests only
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
