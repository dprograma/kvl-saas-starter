import logging

from celery import shared_task

from apps.audit.context import acting_as

from . import reconcile, services

logger = logging.getLogger(__name__)


@shared_task(name="billing.process_renewals")
def process_renewals():
    services.check_pending_renewals()
    ids = list(services.due_subscriptions().values_list("pk", flat=True))
    for sub_id in ids:
        try:
            services.renew(sub_id)
        except Exception:  # one bad subscription must not stop the rest
            logger.exception("Renewal failed for subscription %s", sub_id)
    return len(ids)


@shared_task(name="billing.send_renewal_reminders")
def send_renewal_reminders():
    return services.send_renewal_reminders()


@shared_task(name="billing.confirm_payment", autoretry_for=(Exception,), retry_backoff=True, max_retries=5)
def confirm_payment(reference, source="system"):
    with acting_as(source):
        services.confirm_payment(reference)


@shared_task(name="billing.reconcile_payments")
def reconcile_payments():
    run = reconcile.reconcile_payments()
    return run and {"checked": run.checked, "corrected": run.corrected, "flagged": run.flagged, "errors": run.errors}
