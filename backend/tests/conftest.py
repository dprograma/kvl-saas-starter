import os

import pytest
from django.core.management import call_command
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.orgs.services import create_organization


@pytest.fixture(autouse=True)
def _no_throttle(settings):
    settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK, "DEFAULT_THROTTLE_CLASSES": []}
    from django.core.cache import cache

    cache.clear()


@pytest.fixture
def plans(db):
    call_command("seed_plans", stdout=open(os.devnull, "w"))
    from apps.billing.models import Price

    return {f"{p.plan.code}:{p.currency}:{p.interval}": p for p in Price.objects.select_related("plan")}


@pytest.fixture
def user(db):
    return User.objects.create_user(email="ada@example.com", password="S3cure-pass-123", full_name="Ada")


@pytest.fixture
def org(user):
    return create_organization(owner=user, name="Ada Ltd")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


@pytest.fixture
def anon():
    return APIClient()
