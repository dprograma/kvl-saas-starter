import os

from celery import Celery
from celery.schedules import crontab

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

app = Celery("config")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()

app.conf.beat_schedule = {
    # Charge subscriptions that are due, and retry failed ones, every hour.
    "billing-process-renewals": {
        "task": "billing.process_renewals",
        "schedule": crontab(minute=5),
    },
    # Send reminders a few days before a renewal.
    "billing-send-renewal-reminders": {
        "task": "billing.send_renewal_reminders",
        "schedule": crontab(hour=8, minute=0),
    },
}
