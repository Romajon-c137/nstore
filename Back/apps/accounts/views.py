import secrets
from urllib.parse import urlencode

import httpx
from django.conf import settings
from django.contrib.auth import login, logout, update_session_auth_hash
from django.core import signing
from django.db import transaction
from django.contrib.auth.forms import PasswordResetForm
from django.contrib.auth.tokens import default_token_generator
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.utils.http import urlsafe_base64_decode
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.http import HttpResponseRedirect
from rest_framework import generics, permissions, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Address, Company, CompanyMembership, User
from .serializers import (
    AddressSerializer,
    CsrfSerializer,
    EmptySerializer,
    LoginSerializer,
    PasswordSerializer,
    ProfileSerializer,
    RegisterSerializer,
    ResetConfirmSerializer,
    ResetRequestSerializer,
    UserSerializer,
)


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    authentication_classes = []
    permission_classes = []
    serializer_class = CsrfSerializer

    def get(self, request):
        return Response({"csrf_token": get_token(request)})


@method_decorator(csrf_protect, name="dispatch")
class RegisterView(APIView):
    authentication_classes = []
    permission_classes = []
    serializer_class = RegisterSerializer
    throttle_scope = "auth"

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        login(request, user)
        return Response(UserSerializer(user, context={"request": request}).data, status=status.HTTP_201_CREATED)


@method_decorator(csrf_protect, name="dispatch")
class LoginView(APIView):
    authentication_classes = []
    permission_classes = []
    serializer_class = LoginSerializer
    throttle_scope = "auth"

    def post(self, request):
        serializer = LoginSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        login(request, serializer.validated_data["user"])
        return Response(UserSerializer(serializer.validated_data["user"], context={"request": request}).data)


def _auth_redirect(error=""):
    query = urlencode({"google_error": error}) if error else ""
    return HttpResponseRedirect(f"/login{f'?{query}' if query else ''}")


class GoogleLoginView(APIView):
    authentication_classes = []
    permission_classes = []
    serializer_class = EmptySerializer
    throttle_scope = "auth"

    def get(self, request):
        if not settings.GOOGLE_OAUTH_CLIENT_ID or not settings.GOOGLE_OAUTH_CLIENT_SECRET:
            return _auth_redirect("not_configured")
        state = secrets.token_urlsafe(32)
        request.session["google_oauth_state"] = state
        next_path = request.query_params.get("next", "/cabinet")
        request.session["google_oauth_next"] = next_path if next_path.startswith("/") and not next_path.startswith("//") else "/cabinet"
        invite = request.query_params.get("invite", "")
        if invite:
            request.session["google_oauth_invite"] = invite
        params = {
            "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
            "redirect_uri": settings.GOOGLE_OAUTH_REDIRECT_URI,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "prompt": "select_account",
        }
        return HttpResponseRedirect(f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}")


class GoogleCallbackView(APIView):
    authentication_classes = []
    permission_classes = []
    serializer_class = EmptySerializer
    throttle_scope = "auth"

    @transaction.atomic
    def get(self, request):
        expected_state = request.session.pop("google_oauth_state", "")
        state = request.query_params.get("state", "")
        code = request.query_params.get("code", "")
        if request.query_params.get("error") or not code or not expected_state or not secrets.compare_digest(state, expected_state):
            return _auth_redirect("cancelled" if request.query_params.get("error") else "invalid_state")

        try:
            token_response = httpx.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
                    "client_secret": settings.GOOGLE_OAUTH_CLIENT_SECRET,
                    "code": code,
                    "grant_type": "authorization_code",
                    "redirect_uri": settings.GOOGLE_OAUTH_REDIRECT_URI,
                },
                timeout=10,
            )
            token_response.raise_for_status()
            access_token = token_response.json()["access_token"]
            profile_response = httpx.get(
                "https://openidconnect.googleapis.com/v1/userinfo",
                headers={"Authorization": f"Bearer {access_token}"},
                timeout=10,
            )
            profile_response.raise_for_status()
            profile = profile_response.json()
        except (httpx.HTTPError, KeyError, ValueError):
            return _auth_redirect("provider_error")

        email = str(profile.get("email", "")).strip().lower()
        google_sub = str(profile.get("sub", "")).strip()
        if not email or not google_sub or profile.get("email_verified") is not True:
            return _auth_redirect("email_not_verified")

        subject_user = User.objects.filter(google_sub=google_sub).first()
        email_user = User.objects.filter(email__iexact=email).first()
        if subject_user and email_user and subject_user.pk != email_user.pk:
            return _auth_redirect("account_conflict")
        user = subject_user or email_user
        if user and user.google_sub and user.google_sub != google_sub:
            return _auth_redirect("account_conflict")
        if user is None:
            user = User(email=email, google_sub=google_sub)
            user.set_unusable_password()
        else:
            user.google_sub = google_sub
            user.email = email
        if not user.first_name:
            user.first_name = str(profile.get("given_name", ""))[:150]
        if not user.last_name:
            user.last_name = str(profile.get("family_name", ""))[:150]
        user.save()

        invite = request.session.pop("google_oauth_invite", "")
        if invite and not CompanyMembership.objects.filter(user=user).exists():
            try:
                payload = signing.loads(invite, salt="site-company-invite", max_age=7 * 86400)
                valid = payload["email"].lower() == email and Company.objects.filter(
                    pk=payload["company"], is_active=True,
                    memberships__user_id=payload["inviter"], memberships__role="owner",
                ).exists()
                if valid:
                    CompanyMembership.objects.get_or_create(
                        company_id=payload["company"], user=user,
                        defaults={"role": "buyer", "can_order": payload["can_order"]},
                    )
            except (signing.BadSignature, KeyError, ValueError, TypeError):
                pass

        if not user.is_active:
            return _auth_redirect("account_disabled")
        login(request, user)
        next_path = request.session.pop("google_oauth_next", "/cabinet")
        return HttpResponseRedirect(next_path)


class LogoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EmptySerializer

    def post(self, request):
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = UserSerializer

    def get(self, request):
        return Response(UserSerializer(request.user, context={"request": request}).data)

    def patch(self, request):
        serializer = ProfileSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return self.get(request)


class AddressListCreateView(generics.ListCreateAPIView):
    serializer_class = AddressSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Address.objects.none()
        return Address.objects.filter(user=self.request.user).order_by("-is_default", "label")

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class AddressDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = AddressSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Address.objects.none()
        return Address.objects.filter(user=self.request.user)

class PasswordView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "auth"
    serializer_class = PasswordSerializer
    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not request.user.check_password(serializer.validated_data["old_password"]):
            raise ValidationError("Неверный текущий пароль")
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password"])
        update_session_auth_hash(request, request.user)
        return Response(status=204)

@method_decorator(csrf_protect, name="dispatch")
class ResetRequestView(APIView):
    authentication_classes = []
    permission_classes = []
    throttle_scope = "auth"
    serializer_class = ResetRequestSerializer
    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        form = PasswordResetForm(serializer.validated_data)
        if form.is_valid():
            form.save(domain_override=settings.SITE_DOMAIN, use_https=settings.SITE_USE_HTTPS, from_email=settings.DEFAULT_FROM_EMAIL, email_template_name="accounts/reset_email.txt", subject_template_name="accounts/reset_subject.txt")
        return Response({"detail": "Если аккаунт существует, письмо отправлено"})

@method_decorator(csrf_protect, name="dispatch")
class ResetConfirmView(APIView):
    authentication_classes = []
    permission_classes = []
    throttle_scope = "auth"
    serializer_class = ResetConfirmSerializer
    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            user = User.objects.get(pk=urlsafe_base64_decode(data["uid"]).decode())
        except (ValueError, TypeError, OverflowError, UnicodeDecodeError, User.DoesNotExist):
            raise ValidationError("Недействительная ссылка") from None
        if not default_token_generator.check_token(user, data["token"]):
            raise ValidationError("Недействительная или истёкшая ссылка")
        user.set_password(data["password"])
        user.save(update_fields=["password"])
        return Response(status=204)

class TeamView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "auth"
    serializer_class = EmptySerializer

    def owner_membership(self, request, company_id):
        from django.shortcuts import get_object_or_404

        from .models import CompanyMembership
        return get_object_or_404(CompanyMembership, company_id=company_id, user=request.user, role="owner", company__is_active=True)

    def get(self, request, company_id):
        from .models import CompanyMembership
        self.owner_membership(request, company_id)
        rows = CompanyMembership.objects.filter(company_id=company_id).select_related("user")
        return Response([{"id": str(row.id), "name": row.user.get_full_name(), "email": row.user.email, "role": row.role, "can_order": row.can_order} for row in rows])

    def post(self, request, company_id):
        from django.core import signing
        from django.core.mail import send_mail
        from rest_framework import serializers
        self.owner_membership(request, company_id)
        class InviteSerializer(serializers.Serializer):
            email = serializers.EmailField()
            can_order = serializers.BooleanField(default=True)
        serializer = InviteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].lower()
        token = signing.dumps({"company": str(company_id), "email": email, "can_order": serializer.validated_data["can_order"], "inviter": str(request.user.pk)}, salt="site-company-invite")
        scheme = "https" if settings.SITE_USE_HTTPS else "http"
        url = f"{scheme}://{settings.SITE_DOMAIN}/login?register=1&invite={token}"
        send_mail("Приглашение в компанию nStore", f"Регистрация по приглашению (7 дней): {url}", settings.DEFAULT_FROM_EMAIL, [email])
        return Response({"detail": "Приглашение отправлено"}, status=201)

    def patch(self, request, company_id):
        from django.shortcuts import get_object_or_404
        from rest_framework import serializers

        from .models import CompanyMembership
        self.owner_membership(request, company_id)
        class PermissionSerializer(serializers.Serializer):
            member_id = serializers.UUIDField()
            can_order = serializers.BooleanField()
        serializer = PermissionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        member = get_object_or_404(CompanyMembership, pk=serializer.validated_data["member_id"], company_id=company_id)
        if member.role == "owner":
            raise ValidationError("Права владельца изменяет администратор")
        member.can_order = serializer.validated_data["can_order"]
        member.save(update_fields=["can_order", "updated_at"])
        return Response(status=204)

    def delete(self, request, company_id):
        from django.shortcuts import get_object_or_404
        from rest_framework import serializers

        from .models import CompanyMembership
        self.owner_membership(request, company_id)
        class MemberSerializer(serializers.Serializer):
            member_id = serializers.UUIDField()
        serializer = MemberSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        member = get_object_or_404(CompanyMembership, pk=serializer.validated_data["member_id"], company_id=company_id)
        if member.role == "owner":
            raise ValidationError("Владельца удаляет администратор")
        member.delete()
        return Response(status=204)
