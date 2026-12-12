from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.orgs.models import Organization

from .services import start_trial


@receiver(post_save, sender=Organization)
def give_new_organization_a_trial(sender, instance, created, **kwargs):
    if created:
        start_trial(instance)
