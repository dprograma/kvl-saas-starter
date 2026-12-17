from django.core.management.base import BaseCommand

from apps.billing.models import Plan, Price

PLANS = [
    {
        "code": "starter", "name": "Starter", "sort_order": 1, "is_default_trial": True,
        "description": "For small teams getting started.",
        "features": ["Up to 3 team members", "Email support"],
        "limits": {"seats": 3},
        "prices": [("NGN", "month", 1_000_000), ("NGN", "year", 10_000_000), ("USD", "month", 900), ("USD", "year", 9_000)],
    },
    {
        "code": "growth", "name": "Growth", "sort_order": 2,
        "description": "For growing businesses.",
        "features": ["Up to 10 team members", "Reports", "Priority support"],
        "limits": {"seats": 10, "reports": True},
        "prices": [("NGN", "month", 2_500_000), ("NGN", "year", 25_000_000), ("USD", "month", 2_900), ("USD", "year", 29_000)],
    },
    {
        "code": "business", "name": "Business", "sort_order": 3,
        "description": "For larger organisations.",
        "features": ["Unlimited team members", "Reports", "API access", "Phone support"],
        "limits": {"seats": None, "reports": True, "api": True},
        "prices": [("NGN", "month", 6_000_000), ("NGN", "year", 60_000_000), ("USD", "month", 7_900), ("USD", "year", 79_000)],
    },
]


class Command(BaseCommand):
    help = (
        "Create the example plans on a fresh install. Does nothing once any plan exists, so plans "
        "edited in the staff console are never overwritten. Use --reset to restore the examples."
    )

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="Overwrite the example plans and prices.")

    def handle(self, *args, reset=False, **options):
        if Plan.objects.exists() and not reset:
            self.stdout.write("Plans already exist; leaving them as they are.")
            return
        for data in PLANS:
            data = dict(data)
            prices = data.pop("prices")
            plan, _ = Plan.objects.update_or_create(code=data.pop("code"), defaults=data)
            for currency, interval, amount in prices:
                Price.objects.update_or_create(
                    plan=plan, currency=currency, interval=interval, defaults={"amount": amount, "is_active": True}
                )
            self.stdout.write(f"Saved plan {plan.name}")
