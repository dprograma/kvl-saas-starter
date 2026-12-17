from django.core.management.base import BaseCommand

from apps.billing.reconcile import reconcile_payments


class Command(BaseCommand):
    help = "Check pending and recently failed payments with Paystack/Flutterwave and fix our records."

    def handle(self, *args, **options):
        run = reconcile_payments(triggered_by="command")
        if run is None:
            self.stdout.write("A reconciliation pass is already running.")
            return
        self.stdout.write(
            f"Checked {run.checked}, corrected {run.corrected}, still pending {run.still_pending}, "
            f"flagged {run.flagged}, errors {run.errors}."
        )
