from django.urls import path

from apps.audit.views import OrganizationAuditLogView

from . import views

urlpatterns = [
    path("", views.OrganizationListCreateView.as_view()),
    path("invitations/<str:token>/", views.InvitationLookupView.as_view()),
    path("invitations/<str:token>/accept/", views.InvitationAcceptView.as_view()),
    path("<uuid:org_id>/", views.OrganizationDetailView.as_view()),
    path("<uuid:org_id>/leave/", views.LeaveOrganizationView.as_view()),
    path("<uuid:org_id>/members/", views.MemberListView.as_view()),
    path("<uuid:org_id>/members/<int:member_id>/", views.MemberDetailView.as_view()),
    path("<uuid:org_id>/invitations/", views.InvitationListCreateView.as_view()),
    path("<uuid:org_id>/invitations/<int:invitation_id>/", views.InvitationRevokeView.as_view()),
    path("<uuid:org_id>/audit-logs/", OrganizationAuditLogView.as_view()),
]
