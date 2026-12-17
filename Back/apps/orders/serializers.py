from decimal import Decimal

from rest_framework import serializers

from .models import Order, OrderLine
from .services import CatalogLineRequest, LineRequest, create_catalog_invoice, create_order


class OrderLineSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderLine
        fields = [
            "id",
            "variant",
            "source_ref",
            "sku",
            "title",
            "unit",
            "quantity",
            "unit_price",
            "line_total",
            "currency",
            "available_quantity",
            "availability",
            "availability_checked_at",
        ]


class OrderSerializer(serializers.ModelSerializer):
    lines = OrderLineSerializer(many=True)
    invoice_url = serializers.SerializerMethodField()

    def get_invoice_url(self, order) -> str:
        request = self.context.get("request")
        path = f"/api/v1/orders/{order.pk}/invoice/"
        return request.build_absolute_uri(path) if request else path

    class Meta:
        model = Order
        fields = [
            "id",
            "number",
            "company",
            "status",
            "pricing_state",
            "currency",
            "subtotal",
            "total",
            "contact_name",
            "contact_phone",
            "contact_email",
            "delivery_method",
            "delivery_address",
            "comment",
            "crm_external_id",
            "invoice_url",
            "created_at",
            "lines",
        ]


class CheckoutLineSerializer(serializers.Serializer):
    variant_id = serializers.UUIDField()
    quantity = serializers.DecimalField(max_digits=18, decimal_places=6, min_value=Decimal("0.000001"))


class CheckoutSerializer(serializers.Serializer):
    company_id = serializers.UUIDField(required=False, allow_null=True)
    contact_name = serializers.CharField(max_length=255)
    contact_phone = serializers.CharField(max_length=32)
    contact_email = serializers.EmailField(required=False, allow_blank=True)
    delivery_method = serializers.ChoiceField(choices=["delivery", "pickup"], default="delivery")
    delivery_address_id = serializers.UUIDField(required=False, allow_null=True)
    delivery_address = serializers.CharField(max_length=500, required=False, allow_blank=True)
    comment = serializers.CharField(required=False, allow_blank=True, max_length=2000)
    lines = CheckoutLineSerializer(many=True, allow_empty=False)

    def validate(self, attrs):
        from apps.accounts.models import Address

        address_id = attrs.get("delivery_address_id")
        if attrs.get("delivery_method", "delivery") == "delivery":
            user = self.context["request"].user
            if address_id:
                if not user.is_authenticated:
                    raise serializers.ValidationError({"delivery_address_id": "Войдите для выбора сохранённого адреса"})
                address = Address.objects.filter(pk=address_id, user=user).first()
                if not address:
                    raise serializers.ValidationError({"delivery_address_id": "Адрес недоступен"})
                attrs["delivery_address"] = ", ".join(filter(None, [address.city, address.line]))
            if not attrs.get("delivery_address", "").strip():
                raise serializers.ValidationError({"delivery_address": "Выберите или добавьте адрес доставки"})
        return attrs

    def validate_lines(self, lines):
        if len(lines) > 100:
            raise serializers.ValidationError("В одном заказе допускается не более 100 строк")
        ids = [line["variant_id"] for line in lines]
        if len(ids) != len(set(ids)):
            raise serializers.ValidationError("Один товар нельзя передавать несколькими строками")
        return lines

    def create(self, validated_data):
        request = self.context["request"]
        guest_token = self.context.get("guest_token")
        validated_data.pop("delivery_address_id", None)
        lines = [LineRequest(item["variant_id"], item["quantity"]) for item in validated_data.pop("lines")]
        order, created = create_order(
            user=request.user,
            guest_token=guest_token,
            idempotency_key=self.context["idempotency_key"],
            company_id=validated_data.pop("company_id", None),
            contact={
                "name": validated_data.pop("contact_name"),
                "phone": validated_data.pop("contact_phone"),
                "email": validated_data.pop("contact_email", ""),
            },
            delivery={
                "method": validated_data.pop("delivery_method"),
                "address": validated_data.pop("delivery_address", ""),
                "comment": validated_data.pop("comment", ""),
            },
            lines=lines,
        )
        self.context["was_created"] = created
        return order


class CatalogInvoiceLineSerializer(serializers.Serializer):
    row_id = serializers.CharField(max_length=64)
    quantity = serializers.DecimalField(max_digits=18, decimal_places=6, min_value=Decimal("0.000001"))


class CatalogInvoiceSerializer(serializers.Serializer):
    delivery_address_id = serializers.UUIDField()

    def validate_delivery_address_id(self, value):
        from apps.accounts.models import Address

        if not Address.objects.filter(pk=value, user=self.context["request"].user).exists():
            raise serializers.ValidationError("Выберите доступный адрес доставки")
        return value

    lines = CatalogInvoiceLineSerializer(many=True, allow_empty=False)

    def validate_lines(self, lines):
        if len(lines) > 100:
            raise serializers.ValidationError("В одной накладной допускается не более 100 строк")
        row_ids = [line["row_id"] for line in lines]
        if len(row_ids) != len(set(row_ids)):
            raise serializers.ValidationError("Строки каталога не должны повторяться")
        return lines

    def create(self, validated_data):
        request = self.context["request"]
        lines = [CatalogLineRequest(**line) for line in validated_data["lines"]]
        order, created = create_catalog_invoice(
            user=request.user,
            idempotency_key=self.context["idempotency_key"],
            lines=lines,
            address_id=validated_data["delivery_address_id"],
        )
        self.context["was_created"] = created
        return order
