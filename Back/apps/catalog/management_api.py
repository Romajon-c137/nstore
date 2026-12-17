from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import Count, DecimalField, Max, OuterRef, Q, Subquery, Sum
from django.shortcuts import get_object_or_404
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import filters, generics, permissions, serializers, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Address, CompanyMembership, User
from apps.integrations.models import SyncRun
from apps.integrations.sync_control import PARTS, SyncBusy, fail_sync, locked_control, request_sync
from apps.integrations.tasks import run_onec_sync
from apps.orders.models import Order, OrderLine
from apps.orders.views import OrderInvoiceView

from .models import CatalogControl, Category, Product, ProductMedia, ProductVariant, StockProjection
from .photos import product_has_photo, usable_photos
from .serializers import CategorySerializer, MediaSerializer
from .services import get_pricing_context, resolve_price, total_sellable_stock


class IsSuperuser(permissions.BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_active and request.user.is_superuser)


class ManagedVariantSerializer(serializers.ModelSerializer):
    image_url = serializers.SerializerMethodField()
    images = MediaSerializer(source="media", many=True, read_only=True)
    price = serializers.SerializerMethodField()
    source_price = serializers.SerializerMethodField()
    stock = serializers.SerializerMethodField()

    class Meta:
        model = ProductVariant
        fields = ["id", "sku", "source_name", "display_name", "unit", "package_label", "package_qty", "min_qty", "qty_step", "is_active", "manual_fields", "retail_price_override", "price", "source_price", "stock", "images", "image_url"]

    def get_image_url(self, obj):
        return next((m.external_url for m in obj.media.all() if m.source_ref == f"editorial:{obj.pk}"), "")

    def get_price(self, obj):
        return resolve_price(obj, context=self.pricing_context()).amount

    def pricing_context(self):
        if "retail_context" not in self.context:
            self.context["retail_context"] = get_pricing_context()
        return self.context["retail_context"]

    def get_source_price(self, obj):
        retail = self.pricing_context().price_list
        return next((p.amount for p in obj.prices.all() if retail and p.price_list_id == retail.pk), None)

    def get_stock(self, obj):
        return total_sellable_stock(obj)


class ManagedProductSerializer(serializers.ModelSerializer):
    has_photo = serializers.BooleanField(read_only=True)
    variants = ManagedVariantSerializer(many=True, read_only=True)
    category_name = serializers.CharField(source="category.name", default="Без категории", read_only=True)

    class Meta:
        model = Product
        fields = ["id", "title", "slug", "brand", "description", "seo_title", "seo_description", "category", "category_name", "status", "hit_slot", "promotion_slot", "promotion_price", "has_photo", "manual_fields", "fetched_at", "updated_at", "variants"]


class VariantEditSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    display_name = serializers.CharField(max_length=500, required=False, allow_blank=True)
    unit = serializers.CharField(max_length=32, required=False)
    package_label = serializers.CharField(max_length=255, required=False, allow_blank=True)
    package_qty = serializers.DecimalField(max_digits=18, decimal_places=6, min_value=Decimal("0.000001"), required=False)
    min_qty = serializers.DecimalField(max_digits=18, decimal_places=6, min_value=Decimal("0.000001"), required=False)
    qty_step = serializers.DecimalField(max_digits=18, decimal_places=6, min_value=Decimal("0.000001"), required=False)
    retail_price_override = serializers.DecimalField(max_digits=20, decimal_places=4, min_value=Decimal("0"), allow_null=True, required=False)
    image_url = serializers.URLField(max_length=1000, allow_blank=True, required=False)

    def validate_image_url(self, value):
        if value and not value.startswith("https://"):
            raise serializers.ValidationError("Укажите HTTPS-ссылку на изображение")
        return value


class ProductEditSerializer(serializers.ModelSerializer):
    is_hit = serializers.BooleanField(required=False, write_only=True)
    promotion_price = serializers.DecimalField(max_digits=20, decimal_places=2, min_value=Decimal("0.01"), allow_null=True, required=False)
    variants = VariantEditSerializer(many=True, required=False)

    class Meta:
        model = Product
        fields = ["title", "brand", "description", "seo_title", "seo_description", "category", "status", "is_hit", "promotion_price", "variants"]

    def validate_variants(self, rows):
        ids = [row["id"] for row in rows]
        if len(ids) != len(set(ids)) or len(ids) > 100:
            raise serializers.ValidationError("Переданы повторяющиеся варианты или слишком много строк")
        existing = set(self.instance.variants.filter(pk__in=ids).values_list("pk", flat=True))
        if existing != set(ids):
            raise serializers.ValidationError("Вариант не относится к выбранному товару")
        return rows

    @transaction.atomic
    def update(self, instance, validated_data):
        # The singleton serializes slot allocation; the DB also enforces ten
        # unique numbered slots across every writer, including Django Admin.
        locked_control()
        instance = Product.objects.select_for_update().get(pk=instance.pk)
        if "promotion_price" in validated_data:
            amount = validated_data.pop("promotion_price")
            if amount is None:
                instance.promotion_slot = None
                instance.promotion_price = None
            else:
                retail = get_pricing_context()
                variants_for_sale = instance.variants.filter(is_active=True).select_related("product").prefetch_related("prices")
                prices = [resolve_price(v, context=retail, apply_promotion=False) for v in variants_for_sale]
                if not prices or any(p.amount is None or p.currency != "KZT" or amount >= p.amount for p in prices):
                    raise serializers.ValidationError({"promotion_price": "Акционная цена должна быть ниже обычной цены каждого активного варианта товара."})
                if instance.promotion_slot is None:
                    used = set(Product.objects.exclude(promotion_slot=None).values_list("promotion_slot", flat=True))
                    instance.promotion_slot = next((i for i in range(1, 6) if i not in used), None)
                    if instance.promotion_slot is None:
                        raise serializers.ValidationError({"promotion_price": "Уже выбрано 5 товаров по акции. Сначала уберите один из них."})
                instance.promotion_price = amount
        is_hit = validated_data.pop("is_hit", None)
        variants = validated_data.pop("variants", [])
        if validated_data.get("status") == Product.Status.PUBLISHED:
            existing = usable_photos().filter(variant__product=instance).exists()
            incoming = any(row.get("image_url") for row in variants)
            if not existing and not incoming:
                raise serializers.ValidationError({"status": "Сначала добавьте фотографию товара, затем опубликуйте его."})
        if is_hit is False:
            instance.hit_slot = None
        elif is_hit and instance.hit_slot is None:
            used = set(Product.objects.exclude(hit_slot=None).values_list("hit_slot", flat=True))
            instance.hit_slot = next((i for i in range(1, 11) if i not in used), None)
            if instance.hit_slot is None:
                raise serializers.ValidationError({"is_hit": "Уже выбрано 10 хитов. Сначала снимите отметку с другого товара."})
        manual = set(instance.manual_fields)
        for key, value in validated_data.items():
            if getattr(instance, key) != value and key in {"title", "category"}:
                manual.add(key)
            setattr(instance, key, value)
        instance.manual_fields = sorted(manual)
        instance.save()
        for row in variants:
            variant = ProductVariant.objects.select_for_update().get(pk=row.pop("id"), product=instance)
            image_url = row.pop("image_url", None)
            manual = set(variant.manual_fields)
            for key, value in row.items():
                if getattr(variant, key) != value and key in {"unit", "package_label", "package_qty", "min_qty", "qty_step"}:
                    manual.add(key)
                setattr(variant, key, value)
            variant.manual_fields = sorted(manual)
            variant.save()
            if image_url is not None:
                # Editorial images live separately from imported 1C images.
                source = f"editorial:{variant.pk}"
                if image_url:
                    variant.media.update(is_primary=False)
                    ProductMedia.objects.update_or_create(source_ref=source, defaults={"variant": variant, "external_url": image_url, "is_primary": True, "sort_order": 0})
                else:
                    ProductMedia.objects.filter(source_ref=source).delete()
        return instance


def managed_products():
    variants = ProductVariant.objects.select_related("product").prefetch_related("prices", "stocks__warehouse", "media")
    from django.db.models import Prefetch
    return Product.objects.annotate(has_photo=product_has_photo()).select_related("category").prefetch_related(Prefetch("variants", queryset=variants)).order_by("-has_photo", "title", "pk")


class ManagementPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


class ManagedCustomerSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()
    addresses_count = serializers.IntegerField(read_only=True)
    orders_count = serializers.IntegerField(read_only=True)
    orders_total = serializers.DecimalField(max_digits=20, decimal_places=4, allow_null=True, read_only=True)

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "full_name", "phone", "is_active", "date_joined", "last_login", "addresses_count", "orders_count", "orders_total"]

    def get_full_name(self, obj):
        return obj.get_full_name().strip()


class ManagedAddressSerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(source="company.name", allow_null=True, read_only=True)

    class Meta:
        model = Address
        fields = ["id", "company", "company_name", "label", "city", "line", "comment", "is_default", "created_at", "updated_at"]


class ManagedMembershipSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="company.id", read_only=True)
    name = serializers.CharField(source="company.name", read_only=True)
    bin = serializers.CharField(source="company.bin", read_only=True)
    is_active = serializers.BooleanField(source="company.is_active", read_only=True)

    class Meta:
        model = CompanyMembership
        fields = ["id", "name", "bin", "is_active", "role", "can_order"]


class ManagedOrderLineSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderLine
        fields = ["id", "variant", "source_ref", "sku", "title", "unit", "quantity", "unit_price", "line_total", "currency", "price_list_code", "available_quantity", "availability", "availability_checked_at", "snapshot", "created_at"]


class ManagedOrderSerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(source="company.name", allow_null=True, read_only=True)
    lines = ManagedOrderLineSerializer(many=True, read_only=True)
    invoice_url = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = ["id", "number", "company", "company_name", "status", "pricing_state", "currency", "subtotal", "total", "contact_name", "contact_phone", "contact_email", "delivery_method", "delivery_address", "comment", "crm_external_id", "crm_sent_at", "invoice_url", "created_at", "updated_at", "lines"]

    def get_invoice_url(self, obj):
        return f"/api/v1/manage/customers/{obj.buyer_id}/orders/{obj.pk}/invoice/"


class ManagedInvoiceView(OrderInvoiceView):
    permission_classes = [IsSuperuser]

    def get_queryset(self):
        return Order.objects.filter(buyer_id=self.kwargs.get("customer_id"), buyer__is_superuser=False, buyer__is_staff=False)


class ManagedCustomerDetailSerializer(ManagedCustomerSerializer):
    addresses = ManagedAddressSerializer(many=True, read_only=True)
    companies = serializers.SerializerMethodField()
    orders = ManagedOrderSerializer(many=True, read_only=True)

    class Meta(ManagedCustomerSerializer.Meta):
        fields = [*ManagedCustomerSerializer.Meta.fields, "external_ref", "companies", "addresses", "orders"]

    def get_companies(self, obj):
        return ManagedMembershipSerializer(obj.company_memberships.all(), many=True).data


def managed_customers():
    order_totals = Order.objects.filter(buyer=OuterRef("pk")).values("buyer").annotate(value=Sum("total")).values("value")
    return User.objects.filter(is_superuser=False, is_staff=False).annotate(
        addresses_count=Count("addresses", distinct=True),
        orders_count=Count("orders", distinct=True),
        orders_total=Subquery(order_totals, output_field=DecimalField(max_digits=20, decimal_places=4)),
    ).order_by("-date_joined", "email")


class ManagedCustomersView(generics.ListAPIView):
    permission_classes = [IsSuperuser]
    serializer_class = ManagedCustomerSerializer
    pagination_class = ManagementPagination
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["email", "first_name", "last_name", "phone", "addresses__city", "addresses__line", "company_memberships__company__name", "company_memberships__company__bin"]
    ordering_fields = ["date_joined", "last_login", "email"]
    ordering = ["-date_joined"]

    def get_queryset(self):
        return managed_customers().distinct()


class ManagedCustomerView(generics.RetrieveAPIView):
    permission_classes = [IsSuperuser]
    serializer_class = ManagedCustomerDetailSerializer

    def get_queryset(self):
        return managed_customers().prefetch_related(
            "addresses__company",
            "company_memberships__company",
            "orders__company",
            "orders__lines",
        )


class PhotoFirstOrdering(filters.OrderingFilter):
    def get_ordering(self, request, queryset, view):
        ordering = super().get_ordering(request, queryset, view) or ["title", "id"]
        if request.query_params.get("hits") == "1" and not request.query_params.get("ordering"):
            ordering = ["hit_slot", *ordering]
        return ["-has_photo", *ordering]


class ManagedProductsView(generics.ListAPIView):
    permission_classes = [IsSuperuser]
    serializer_class = ManagedProductSerializer
    pagination_class = ManagementPagination
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, PhotoFirstOrdering]
    filterset_fields = ["status", "category"]
    search_fields = ["title", "brand", "variants__sku", "variants__source_name", "variants__display_name"]
    ordering_fields = ["title", "updated_at", "hit_slot"]
    ordering = ["title", "id"]

    def get_queryset(self):
        queryset = managed_products()
        if self.request.query_params.get("promotions") == "1":
            queryset = queryset.filter(promotion_slot__isnull=False)
        if self.request.query_params.get("hits") == "1":
            queryset = queryset.filter(hit_slot__isnull=False).order_by("hit_slot")
        if self.request.query_params.get("has_photo") in {"0", "1"}:
            queryset = queryset.filter(has_photo=self.request.query_params["has_photo"] == "1")
        return queryset.distinct()


class ManagedProductView(APIView):
    permission_classes = [IsSuperuser]

    def get(self, request, pk):
        return Response(ManagedProductSerializer(get_object_or_404(managed_products(), pk=pk)).data)

    def patch(self, request, pk):
        product = get_object_or_404(Product, pk=pk)
        serializer = ProductEditSerializer(product, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(ManagedProductSerializer(managed_products().get(pk=pk)).data)


class SyncRunSerializer(serializers.ModelSerializer):
    class Meta:
        model = SyncRun
        fields = ["id", "kind", "status", "requested_parts", "created_at", "started_at", "finished_at", "counters", "error"]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Older logs predate sanitized errors and may contain source URLs.
        if instance.error and not instance.requested_parts:
            data["error"] = "Предыдущее обновление не завершено. Проверьте подключение к 1С."
        return data


class ManagementOverview(APIView):
    permission_classes = [IsSuperuser]

    def get(self, request):
        control, _ = CatalogControl.objects.get_or_create(pk=1)
        counts = Product.objects.aggregate(total=Count("id"), published=Count("id", filter=Q(status="published")), hidden=Count("id", filter=~Q(status="published")), hits=Count("id", filter=Q(hit_slot__isnull=False)))
        latest_stock = StockProjection.objects.aggregate(at=Max("checked_at"))["at"]
        return Response({
            "counts": counts, "categories": CategorySerializer(Category.objects.all(), many=True).data,
            "automatic_sync_enabled": control.automatic_sync_enabled,
            "schedule_enabled": settings.ONEC_SYNC_ENABLED,
            "stock_interval_seconds": float(getattr(settings, "ONEC_STOCK_SYNC_SECONDS", 300)),
            "catalog_interval_seconds": float(getattr(settings, "ONEC_CATALOG_SYNC_SECONDS", 3600)),
            "onec_configured": bool(settings.ONEC_BASE_URL and settings.ONEC_USERNAME and settings.ONEC_PASSWORD),
            "last_stock_at": latest_stock,
            "active_sync_id": str(control.active_sync_id) if control.active_sync_id else None,
            "runs": SyncRunSerializer(SyncRun.objects.all()[:15], many=True).data,
        })

    def patch(self, request):
        class SettingsSerializer(serializers.Serializer):
            automatic_sync_enabled = serializers.BooleanField()
        serializer = SettingsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            control = locked_control()
            control.automatic_sync_enabled = serializer.validated_data["automatic_sync_enabled"]
            control.save(update_fields=["automatic_sync_enabled"])
        return self.get(request)


class ManagementSync(APIView):
    permission_classes = [IsSuperuser]
    throttle_scope = "manage_sync"

    def post(self, request):
        class RequestSerializer(serializers.Serializer):
            parts = serializers.ListField(child=serializers.ChoiceField(choices=PARTS), allow_empty=False, max_length=4)
        serializer = RequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not (settings.ONEC_BASE_URL and settings.ONEC_USERNAME and settings.ONEC_PASSWORD):
            raise serializers.ValidationError("Подключение к 1С ещё не настроено")
        parts = list(dict.fromkeys(serializer.validated_data["parts"]))
        try:
            run = request_sync(parts, user=request.user)
        except SyncBusy as exc:
            return Response({"error": {"details": str(exc)}}, status=status.HTTP_409_CONFLICT)
        try:
            run_onec_sync.delay(str(run.id))
        except Exception:
            fail_sync(run.id, "Не удалось передать обновление в очередь. Повторите попытку позже.")
            return Response({"error": {"details": "Сервис обновлений временно недоступен"}}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response(SyncRunSerializer(run).data, status=status.HTTP_202_ACCEPTED)
