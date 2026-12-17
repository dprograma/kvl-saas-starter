import logging

from django.db import transaction

from .context import current_actor
from .models import AuditLog

logger = logging.getLogger(__name__)


def diff(obj, before, fields):
    """Changes between a dict of old values and the object's current values."""
    out = {}
    for name in fields:
        new = getattr(obj, name)
        new = getattr(new, "pk", new)
        old = before.get(name)
        if old != new:
            out[name] = [_plain(old), _plain(new)]
    return out


def snapshot(obj, fields):
    return {name: getattr(getattr(obj, name), "pk", getattr(obj, name)) for name in fields}


def _plain(value):
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def record(action, *, organization=None, target=None, message="", changes=None, metadata=None, actor=None):
    """Write one audit entry. Never raises: a logging failure must not undo real work.

    Inside a transaction the entry is written in a savepoint, so it is rolled
    back together with the change it describes.
    """
    user, label, ip = current_actor()
    if actor is not None:  # explicit actor, e.g. a login before request.user is set
        user, label = actor, actor.email
    try:
        with transaction.atomic():
            return AuditLog.objects.create(
                actor=user,
                actor_label=label[:120],
                organization=organization,
                action=action,
                target_type=target.__class__.__name__.lower() if target is not None else "",
                target_id=str(getattr(target, "pk", "") or "") if target is not None else "",
                message=message[:255],
                changes=changes or {},
                metadata=metadata or {},
                ip_address=ip,
            )
    except Exception:
        logger.exception("Could not write audit entry %s", action)
        return None
