from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core import signing
from django.db import transaction
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .models import Address, Company, CompanyMembership, User


class EmptySerializer(serializers.Serializer):
    pass


class CsrfSerializer(serializers.Serializer):
    csrf_token = serializers.CharField(read_only=True)


class CompanySerializer(serializers.ModelSerializer):
    role = serializers.SerializerMethodField()
    can_order = serializers.SerializerMethodField()

    class Meta:
        model = Company
        fields = ["id", "name", "bin", "role", "can_order"]

    def _membership(self, obj):
        return next((m for m in obj.memberships.all() if m.user_id == self.context["request"].user.id), None)

    @extend_schema_field(serializers.ChoiceField(choices=["owner", "buyer", "viewer"], allow_null=True))
    def get_role(self, obj):
        membership = self._membership(obj)
        return membership.role if membership else None

    @extend_schema_field(serializers.BooleanField())
    def get_can_order(self, obj):
        membership = self._membership(obj)
        return bool(membership and membership.can_order)


class UserSerializer(serializers.ModelSerializer):
    companies = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "phone", "companies", "is_superuser"]
        read_only_fields = ["is_superuser"]

    @extend_schema_field(CompanySerializer(many=True))
    def get_companies(self, obj):
        companies = Company.objects.filter(memberships__user=obj, is_active=True).prefetch_related("memberships")
        return CompanySerializer(companies, many=True, context=self.context).data


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = User
        fields = ["email", "password", "first_name", "last_name", "phone", "company_name", "company_bin", "invite"]

    company_name = serializers.CharField(max_length=255, required=False, allow_blank=True, write_only=True)
    company_bin = serializers.CharField(max_length=32, required=False, allow_blank=True, write_only=True)
    invite = serializers.CharField(required=False, write_only=True)

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate(self, attrs):
        if attrs.get("invite"):
            try:
                invite = signing.loads(attrs["invite"], salt="site-company-invite", max_age=7*86400)
                if invite["email"].lower() != attrs["email"].lower() or not Company.objects.filter(pk=invite["company"], is_active=True, memberships__user_id=invite["inviter"], memberships__role="owner").exists():
                    raise serializers.ValidationError("Приглашение недействительно для этого адреса")
            except (signing.BadSignature, KeyError, ValueError, TypeError):
                raise serializers.ValidationError("Приглашение истекло или недействительно") from None
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        company_name = validated_data.pop("company_name", "").strip()
        company_bin = validated_data.pop("company_bin", "")
        token = validated_data.pop("invite", "")
        user = User.objects.create_user(**validated_data)
        if token:
            invite = signing.loads(token, salt="site-company-invite", max_age=7*86400)
            CompanyMembership.objects.create(company_id=invite["company"], user=user, role="buyer", can_order=invite["can_order"])
        elif company_name:
            company = Company.objects.create(name=company_name, bin=company_bin)
            CompanyMembership.objects.create(company=company, user=user, role="owner")
        return user


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(trim_whitespace=False)

    def validate(self, attrs):
        user = authenticate(request=self.context.get("request"), email=attrs["email"], password=attrs["password"])
        if not user or not user.is_active:
            raise serializers.ValidationError("Неверный email или пароль")
        attrs["user"] = user
        return attrs


class AddressSerializer(serializers.ModelSerializer):
    class Meta:
        model = Address
        fields = ["id", "company", "label", "city", "line", "comment", "is_default"]

    def validate_company(self, company):
        user = self.context["request"].user
        if company and not CompanyMembership.objects.filter(company=company, user=user).exists():
            raise serializers.ValidationError("Нет доступа к компании")
        return company

class ProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["email", "first_name", "last_name", "phone"]

class PasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField()
    new_password = serializers.CharField(validators=[validate_password])

class ResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()

class ResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    password = serializers.CharField(validators=[validate_password])
