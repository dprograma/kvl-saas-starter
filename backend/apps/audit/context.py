"""Who is acting right now: the signed-in user, or a named system actor."""
from contextlib import contextmanager
from contextvars import ContextVar

_request = ContextVar("audit_request", default=None)
_actor = ContextVar("audit_actor", default=None)


def set_request(request):
    return _request.set(request)


def reset_request(token):
    _request.reset(token)


def current_request():
    return _request.get()


@contextmanager
def acting_as(label):
    """Attribute audit entries inside this block to a system actor, e.g. "reconciler"."""
    token = _actor.set(label)
    try:
        yield
    finally:
        _actor.reset(token)


def current_actor():
    """Return (user or None, label, ip)."""
    label = _actor.get()
    request = _request.get()
    user = getattr(request, "user", None) if request is not None else None
    if user is not None and not user.is_authenticated:
        user = None
    ip = client_ip(request) if request is not None else None
    if label:
        return user, label, ip
    if user is not None:
        return user, user.email, ip
    return None, "anonymous" if request is not None else "system", ip


def client_ip(request):
    # Caddy sets X-Forwarded-For; the first address is the client.
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    ip = forwarded.split(",")[0].strip() if forwarded else request.META.get("REMOTE_ADDR")
    return ip or None
