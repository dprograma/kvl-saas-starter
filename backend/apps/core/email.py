from django.conf import settings
from django.core.mail import send_mail
from django.template.loader import render_to_string


def send_templated_email(to, template, context):
    """Render ``emails/<template>.txt`` (first line is the subject) and send it."""
    ctx = {"app_name": settings.APP_NAME, "frontend_url": settings.FRONTEND_URL, **context}
    rendered = render_to_string(f"emails/{template}.txt", ctx).strip()
    subject, _, body = rendered.partition("\n")
    send_mail(subject.strip(), body.strip(), settings.DEFAULT_FROM_EMAIL, [to])
