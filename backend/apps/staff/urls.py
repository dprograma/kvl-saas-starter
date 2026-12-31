from django.urls import path

from . import views as v

urlpatterns = [
    path("overview/", v.OverviewView.as_view()),
    path("organizations/", v.OrganizationList.as_view()),
    path("organizations/<uuid:pk>/", v.OrganizationDetail.as_view()),
    path("users/", v.UserList.as_view()),
    path("users/<int:pk>/", v.UserDetail.as_view()),
    path("users/<int:pk>/<str:action>/", v.UserAction.as_view()),
    path("subscriptions/", v.SubscriptionList.as_view()),
    path("subscriptions/<int:pk>/<str:action>/", v.SubscriptionAction.as_view()),
    path("payments/", v.PaymentList.as_view()),
    path("payments/<uuid:pk>/", v.PaymentDetail.as_view()),
    path("payments/<uuid:pk>/<str:action>/", v.PaymentAction.as_view()),
    path("reconciliation/runs/", v.ReconciliationRunList.as_view()),
    path("reconciliation/runs/<int:pk>/", v.ReconciliationRunDetail.as_view()),
    path("reconciliation/run/", v.ReconciliationRunNow.as_view()),
    path("webhooks/", v.WebhookList.as_view()),
    path("webhooks/<int:pk>/", v.WebhookDetail.as_view()),
    path("webhooks/<int:pk>/replay/", v.WebhookReplay.as_view()),
    path("audit-logs/", v.AuditList.as_view()),
    path("plans/", v.PlanList.as_view()),
    path("plans/<int:pk>/", v.PlanDetail.as_view()),
    path("plans/<int:pk>/prices/", v.PriceCreate.as_view()),
    path("prices/", v.PriceOptions.as_view()),
    path("prices/<int:pk>/", v.PriceDetail.as_view()),
    path("gateways/", v.GatewayList.as_view()),
    path("gateways/<str:name>/", v.GatewayDetail.as_view()),
]
