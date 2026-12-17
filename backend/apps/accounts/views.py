from django.contrib.auth import password_validation
from django.contrib.auth.models import update_last_login
from django.db import transaction
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from apps.audit import services as audit
from apps.orgs.services import create_organization

from . import serializers as s
from .google import GoogleAuthError, verify_id_token
from .models import User
from .services import issue_tokens, send_password_reset_email, send_verification_email
from .tokens import read_reset_token, read_verify_token


class PublicView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


class RegisterView(PublicView):
    def post(self, request):
        ser = s.RegisterSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        with transaction.atomic():
            user = User.objects.create_user(
                email=data["email"], password=data["password"], full_name=data.get("full_name", "")
            )
            org_name = data.get("organization_name") or f"{user.full_name or user.email.split('@')[0]}'s workspace"
            org = create_organization(owner=user, name=org_name)
            audit.record("auth.registered", actor=user, organization=org, target=user)
        send_verification_email(user)
        return Response(
            {"user": s.UserSerializer(user).data, "organization_id": str(org.id), **issue_tokens(user)},
            status=status.HTTP_201_CREATED,
        )


class LoginView(PublicView):
    def post(self, request):
        ser = s.LoginSerializer(data=request.data)
        if not ser.is_valid():
            audit.record("auth.login_failed", message="Wrong email or password",
                         metadata={"email": str(request.data.get("email", ""))[:254]})
            ser.is_valid(raise_exception=True)
        user = ser.validated_data["user"]
        update_last_login(None, user)
        audit.record("auth.login", actor=user, target=user)
        return Response({"user": s.UserSerializer(user).data, **issue_tokens(user)})


class GoogleLoginView(PublicView):
    def post(self, request):
        ser = s.TokenSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            info = verify_id_token(ser.validated_data["token"])
        except GoogleAuthError as exc:
            return Response({"error": {"code": "google_auth", "message": str(exc)}}, status=400)
        with transaction.atomic():
            user, created = User.objects.get_or_create(
                email=info["email"], defaults={"full_name": info["name"], "email_verified": True}
            )
            if created:
                user.set_unusable_password()
                user.save(update_fields=["password"])
                org = create_organization(owner=user, name=f"{info['name'] or info['email'].split('@')[0]}'s workspace")
                audit.record("auth.registered", actor=user, organization=org, target=user, metadata={"method": "google"})
            elif not user.email_verified:
                user.email_verified = True
                user.save(update_fields=["email_verified"])
        update_last_login(None, user)
        audit.record("auth.login", actor=user, target=user, metadata={"method": "google"})
        return Response({"user": s.UserSerializer(user).data, "created": created, **issue_tokens(user)})


class LogoutView(APIView):
    def post(self, request):
        try:
            RefreshToken(request.data.get("refresh", "")).blacklist()
        except TokenError:
            pass
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(s.UserSerializer(request.user).data)

    def patch(self, request):
        ser = s.UserSerializer(request.user, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class VerifyEmailView(PublicView):
    def post(self, request):
        ser = s.TokenSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = read_verify_token(ser.validated_data["token"])
        if not user:
            return Response({"error": {"code": "invalid_token", "message": "This link is invalid or has expired."}}, status=400)
        if not user.email_verified:
            user.email_verified = True
            user.save(update_fields=["email_verified"])
            audit.record("auth.email_verified", actor=user, target=user)
        return Response({"verified": True})


class ResendVerificationView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        if not request.user.email_verified:
            send_verification_email(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PasswordResetRequestView(PublicView):
    def post(self, request):
        email = str(request.data.get("email", "")).lower()
        user = User.objects.filter(email=email, is_active=True).first()
        if user:
            send_password_reset_email(user)
        # Same answer either way, so the endpoint can't be used to find accounts.
        return Response({"sent": True})


class PasswordResetConfirmView(PublicView):
    def post(self, request):
        ser = s.PasswordResetConfirmSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = read_reset_token(ser.validated_data["token"])
        if not user:
            return Response({"error": {"code": "invalid_token", "message": "This link is invalid or has expired."}}, status=400)
        password_validation.validate_password(ser.validated_data["password"], user)
        user.set_password(ser.validated_data["password"])
        user.save(update_fields=["password"])
        audit.record("auth.password_reset", actor=user, target=user)
        return Response({"reset": True})


class ChangePasswordView(APIView):
    def post(self, request):
        ser = s.ChangePasswordSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = request.user
        if user.has_usable_password() and not user.check_password(ser.validated_data["current_password"]):
            return Response({"error": {"code": "invalid_password", "message": "Current password is incorrect."}}, status=400)
        password_validation.validate_password(ser.validated_data["new_password"], user)
        user.set_password(ser.validated_data["new_password"])
        user.save(update_fields=["password"])
        audit.record("auth.password_changed", target=user)
        return Response(status=status.HTTP_204_NO_CONTENT)
