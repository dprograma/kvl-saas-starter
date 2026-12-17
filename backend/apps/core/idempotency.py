"""Redis-backed helpers that stop the same work from running twice.

Redis is the fast first line of defence. The database is still the final
guarantee: payments are updated under row locks (SELECT ... FOR UPDATE) and
webhook events have a unique constraint. So if Redis is unreachable these
helpers log a warning and let the work through rather than block payments.
"""
import hashlib
import json
import logging
import uuid
from contextlib import contextmanager
from functools import wraps

from django.conf import settings
from django.core.cache import cache
from rest_framework.response import Response

logger = logging.getLogger(__name__)


class Busy(Exception):
    """Another worker holds the lock for this piece of work."""


def _safe(op, *args, default=None):
    try:
        return op(*args)
    except Exception:  # Redis down or misconfigured
        logger.warning("Cache unavailable for %s; continuing without it", op.__name__, exc_info=True)
        return default


@contextmanager
def lock(name, timeout=60):
    """Hold a short distributed lock, or raise Busy if someone else holds it.

    ``timeout`` (seconds) is a safety net: the lock expires on its own if the
    worker holding it crashes.
    """
    key = f"lock:{name}"
    token = uuid.uuid4().hex
    acquired = _safe(cache.add, key, token, timeout, default=True)
    if not acquired:
        raise Busy(name)
    try:
        yield
    finally:
        if _safe(cache.get, key) == token:
            _safe(cache.delete, key)


def first_time(name, ttl):
    """True the first time ``name`` is seen within ``ttl`` seconds, False after."""
    return bool(_safe(cache.add, f"once:{name}", 1, ttl, default=True))


def _fingerprint(request):
    try:
        body = json.dumps(request.data, sort_keys=True, default=str)
    except Exception:
        body = ""
    return hashlib.sha256(f"{request.method}:{request.path}:{body}".encode()).hexdigest()


def idempotent(view_method):
    """Make a DRF ``post`` safe to retry with an ``Idempotency-Key`` header.

    The first request runs normally and its response is stored for
    IDEMPOTENCY_KEY_TTL_HOURS. A retry with the same key gets the stored
    response back (with ``Idempotent-Replayed: true``) instead of creating a
    second checkout, charge or change. Requests without the header behave as
    before.
    """

    @wraps(view_method)
    def wrapper(self, request, *args, **kwargs):
        key = request.headers.get("Idempotency-Key", "").strip()
        if not key:
            return view_method(self, request, *args, **kwargs)
        if len(key) > 128:
            return _error("idempotency_key", "Idempotency-Key must be 128 characters or fewer.", 400)
        user_id = getattr(request.user, "pk", None) or "anon"
        scope = hashlib.sha256(f"{user_id}:{request.path}:{key}".encode()).hexdigest()
        cache_key = f"idem:{scope}"
        fingerprint = _fingerprint(request)

        stored = _safe(cache.get, cache_key)
        if stored is None and _safe(cache.add, cache_key, {"fp": fingerprint, "state": "running"}, 120, default=True):
            try:
                response = view_method(self, request, *args, **kwargs)
            except Exception:
                _safe(cache.delete, cache_key)
                raise
            if response.status_code >= 500:
                _safe(cache.delete, cache_key)  # let the client retry a server error
            else:
                ttl = settings.IDEMPOTENCY_KEY_TTL_HOURS * 3600
                saved = {"fp": fingerprint, "state": "done", "status": response.status_code, "data": response.data}
                _safe(cache.set, cache_key, saved, ttl)
            return response

        stored = stored or _safe(cache.get, cache_key) or {}
        if stored.get("fp") not in (None, fingerprint):
            return _error("idempotency_key", "This Idempotency-Key was already used for a different request.", 422)
        if stored.get("state") != "done":
            return _error("in_progress", "The same request is still being processed. Try again shortly.", 409)
        response = Response(stored["data"], status=stored["status"])
        response["Idempotent-Replayed"] = "true"
        return response

    return wrapper


def _error(code, message, status):
    return Response({"error": {"code": code, "message": message}}, status=status)
