from django.urls import path

from . import views

urlpatterns = [
    path("plans/", views.PlanListView.as_view()),
    path("webhooks/<str:gateway_name>/", views.webhook),
    path("<uuid:org_id>/subscription/", views.SubscriptionView.as_view()),
    path("<uuid:org_id>/checkout/", views.CheckoutView.as_view()),
    path("<uuid:org_id>/pay-now/", views.PayNowView.as_view()),
    path("<uuid:org_id>/update-card/", views.UpdateCardView.as_view()),
    path("<uuid:org_id>/verify/", views.VerifyView.as_view()),
    path("<uuid:org_id>/change-plan/", views.ChangePlanView.as_view()),
    path("<uuid:org_id>/cancel/", views.CancelView.as_view()),
    path("<uuid:org_id>/resume/", views.ResumeView.as_view()),
    path("<uuid:org_id>/payments/", views.PaymentListView.as_view()),
]
