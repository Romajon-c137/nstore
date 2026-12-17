import base64
import uuid
from decimal import Decimal
from unittest.mock import Mock, patch

import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import Company, CompanyMembership, User
from apps.catalog.models import CompanyPriceList, Price, PriceList
from apps.integrations.crm import CRMClient
from apps.integrations.models import OutboxEvent
from apps.integrations.tasks import process_event
from apps.orders.models import Order


@pytest.mark.django_db
def test_guest_checkout_accepts_quantity_above_stock_and_is_idempotent(catalog_item):
    variant, _ = catalog_item
    client = APIClient()
    headers = {"HTTP_IDEMPOTENCY_KEY": "checkout-1", "HTTP_X_GUEST_TOKEN": str(uuid.uuid4())}
    payload = {
        "contact_name": "Тест",
        "contact_phone": "+77000000000",
        "delivery_method": "delivery",
        "delivery_address": "Алматы",
        "lines": [{"variant_id": str(variant.id), "quantity": "5"}],
    }

    first = client.post("/api/v1/checkout/", payload, format="json", **headers)
    second = client.post("/api/v1/checkout/", payload, format="json", **headers)

    assert first.status_code == 201, first.data
    assert second.status_code == 200, second.data
    assert first.data["id"] == second.data["id"]
    assert Order.objects.count() == 1
    line = Order.objects.get().lines.get()
    assert line.availability == "insufficient"
    assert line.quantity == Decimal("5")
    assert OutboxEvent.objects.filter(aggregate_id=first.data["id"]).count() == 1


@pytest.mark.django_db
def test_invoice_failure_does_not_rollback_order_or_outbox(catalog_item, monkeypatch):
    variant, _ = catalog_item
    client = APIClient()

    def fail_invoice(_order):
        raise OSError("document storage unavailable")

    monkeypatch.setattr("apps.orders.invoice.ensure_invoice", fail_invoice)
    response = client.post(
        "/api/v1/checkout/",
        {
            "contact_name": "Тест",
            "contact_phone": "+77000000000",
            "delivery_address": "Астана, Тестовая 1",
            "lines": [{"variant_id": str(variant.id), "quantity": "1"}],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="checkout-without-invoice",
        HTTP_X_GUEST_TOKEN=str(uuid.uuid4()),
    )

    assert response.status_code == 201, response.data
    order = Order.objects.get(pk=response.data["id"])
    assert not order.invoice_pdf
    assert OutboxEvent.objects.filter(topic="order.submit_to_crm", aggregate_id=order.id).count() == 1


@pytest.mark.django_db
def test_checkout_generates_private_pdf_invoice(catalog_item, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    variant, _ = catalog_item
    user = User.objects.create_user(email="invoice@example.com", password="safe-pass-123")
    client = APIClient()
    client.force_authenticate(user)

    created = client.post(
        "/api/v1/checkout/",
        {
            "contact_name": "Иван <ИП>",
            "contact_phone": "+77000000000",
            "delivery_address": "Астана, Тестовая 1",
            "lines": [{"variant_id": str(variant.id), "quantity": "1"}],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="invoice-pdf",
    )

    assert created.status_code == 201, created.data
    assert created.data["invoice_url"].endswith(f"/api/v1/orders/{created.data['id']}/invoice/")
    order = Order.objects.get(pk=created.data["id"])
    with order.invoice_pdf.open("rb") as invoice:
        assert invoice.read(5) == b"%PDF-"
    assert client.get(f"/api/v1/orders/{order.id}/invoice/").status_code == 200
    assert APIClient().get(f"/api/v1/orders/{order.id}/invoice/").status_code in {401, 403}


@pytest.mark.django_db
def test_cabinet_catalog_invoice_is_idempotent_and_queued_for_crm(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    user = User.objects.create_user(email="catalog-invoice@example.com", password="safe-pass-123", first_name="Buyer")
    client = APIClient()
    client.force_authenticate(user)
    from apps.accounts.models import Address

    address = Address.objects.create(user=user, label="Офис", city="Астана", line="Тестовая 1")
    payload = {
        "delivery_address_id": str(address.pk),
        "lines": [
            {"row_id": "cc_0eb79180999050f8", "title": "Подменённое название", "quantity": "24", "unit_price": "1"},
            {"row_id": "cc_7a61630ac21dde58", "title": "Подменённое название", "quantity": "2", "unit_price": "1"},
        ],
    }

    first = client.post("/api/v1/catalog-invoice/", payload, format="json", HTTP_IDEMPOTENCY_KEY="catalog-invoice-1")
    second = client.post("/api/v1/catalog-invoice/", payload, format="json", HTTP_IDEMPOTENCY_KEY="catalog-invoice-1")

    assert first.status_code == 201, first.data
    assert second.status_code == 200, second.data
    assert first.data["id"] == second.data["id"]
    order = Order.objects.get(pk=first.data["id"])
    assert order.pricing_state == Order.PricingState.NEEDS_CONFIRMATION
    assert order.delivery_address == "Астана, Тестовая 1"
    assert order.total == Decimal("12174")
    assert order.lines.count() == 2
    assert order.lines.filter(variant__isnull=True, availability="unknown").count() == 2
    assert list(order.lines.values_list("title", "unit_price")) == [
        ("Coca-Cola стекло", Decimal("446")),
        ("Red Bull Sugarfree", Decimal("735")),
    ]
    assert OutboxEvent.objects.filter(topic="order.submit_to_crm", aggregate_id=order.id).count() == 1
    with order.invoice_pdf.open("rb") as invoice:
        assert invoice.read(5) == b"%PDF-"


@pytest.mark.django_db
def test_cabinet_catalog_invoice_requires_login():
    response = APIClient().post(
        "/api/v1/catalog-invoice/",
        {"lines": [{"row_id": "1", "title": "Товар", "quantity": "1", "unit_price": "100"}]},
        format="json",
        HTTP_IDEMPOTENCY_KEY="anonymous-catalog-invoice",
    )
    assert response.status_code in {401, 403}


@pytest.mark.django_db
@override_settings(
    CRM_MODE="http",
    CRM_BASE_URL="https://crm.example/api",
    CRM_API_KEY="test-token",
    CRM_AUTH_HEADER="Authorization",
    CRM_AUTH_PREFIX="Bearer ",
    CRM_PIPELINE_ID="pipeline-1",
    CRM_STAGE_ID="stage-1",
)
def test_crm_order_payload_contains_pdf_document(catalog_item, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    variant, _ = catalog_item
    user = User.objects.create_user(email="crm-order@example.com", password="safe-pass-123")
    client = APIClient()
    client.force_authenticate(user)
    created = client.post(
        "/api/v1/checkout/",
        {
            "contact_name": "Заказчик",
            "contact_phone": "+77000000000",
            "delivery_address": "Астана, Тестовая 1",
            "lines": [{"variant_id": str(variant.id), "quantity": "1"}],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="crm-pdf-payload",
    )
    response = Mock(status_code=201)
    response.json.return_value = {"id": "deal-1", "duplicate": False}
    response.raise_for_status.return_value = None

    with patch("apps.integrations.crm.httpx.post", return_value=response) as post:
        external_id, _, _ = CRMClient().submit_order(Order.objects.get(pk=created.data["id"]))

    payload = post.call_args.kwargs["json"]
    assert external_id == "deal-1"
    assert post.call_args.args[0] == "https://crm.example/api/integrations/v1/deals"
    assert payload["pipelineId"] == "pipeline-1"
    assert payload["document"]["mimeType"] == "application/pdf"
    assert base64.b64decode(payload["document"]["contentBase64"]).startswith(b"%PDF-")


@pytest.mark.django_db
def test_zero_stock_is_absent_but_order_is_accepted(catalog_item):
    variant, stock = catalog_item
    stock.quantity = 0
    stock.save()
    client = APIClient()
    response = client.post(
        "/api/v1/checkout/",
        {
            "contact_name": "Тест",
            "contact_phone": "+77000000000",
            "delivery_address": "Астана, Тестовая 1",
            "lines": [{"variant_id": str(variant.id), "quantity": "1"}],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="checkout-zero",
        HTTP_X_GUEST_TOKEN=str(uuid.uuid4()),
    )
    assert response.status_code == 201, response.data
    assert response.data["lines"][0]["availability"] == "absent"


@pytest.mark.django_db
def test_case_product_cannot_be_ordered_by_single_units(catalog_item):
    variant, _ = catalog_item
    variant.package_label = "Кейс"
    variant.package_qty = Decimal("12")
    variant.min_qty = Decimal("12")
    variant.qty_step = Decimal("12")
    variant.save(update_fields=["package_label", "package_qty", "min_qty", "qty_step"])
    client = APIClient()
    headers = {"HTTP_X_GUEST_TOKEN": str(uuid.uuid4())}
    payload = {
        "contact_name": "Тест",
        "contact_phone": "+77000000000",
        "delivery_address": "Астана, Тестовая 1",
        "lines": [{"variant_id": str(variant.id), "quantity": "1"}],
    }

    rejected = client.post("/api/v1/checkout/", payload, format="json", HTTP_IDEMPOTENCY_KEY="case-single", **headers)
    accepted = client.post(
        "/api/v1/checkout/",
        {**payload, "lines": [{"variant_id": str(variant.id), "quantity": "12"}]},
        format="json",
        HTTP_IDEMPOTENCY_KEY="case-full",
        **headers,
    )

    assert rejected.status_code == 400
    assert "минимум 12" in str(rejected.data)
    assert accepted.status_code == 201, accepted.data


@pytest.mark.django_db
def test_missing_price_is_null_and_does_not_become_zero(catalog_item):
    variant, _ = catalog_item
    variant.prices.all().delete()
    client = APIClient()
    response = client.post(
        "/api/v1/checkout/",
        {
            "contact_name": "Тест",
            "contact_phone": "+77000000000",
            "delivery_address": "Астана, Тестовая 1",
            "lines": [{"variant_id": str(variant.id), "quantity": "1"}],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="checkout-no-price",
        HTTP_X_GUEST_TOKEN=str(uuid.uuid4()),
    )
    assert response.status_code == 201, response.data
    assert response.data["pricing_state"] == "needs_confirmation"
    assert response.data["total"] is None
    assert response.data["lines"][0]["unit_price"] is None


@pytest.mark.django_db(transaction=True)
@override_settings(CRM_MODE="mock", ONEC_BASE_URL="", ONEC_USERNAME="", ONEC_PASSWORD="")
def test_outbox_delivery_marks_order_sent(catalog_item):
    variant, _ = catalog_item
    client = APIClient()
    response = client.post(
        "/api/v1/checkout/",
        {
            "contact_name": "Тест",
            "contact_phone": "+77000000000",
            "delivery_address": "Астана, Тестовая 1",
            "lines": [{"variant_id": str(variant.id), "quantity": "1"}],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="checkout-crm",
        HTTP_X_GUEST_TOKEN=str(uuid.uuid4()),
    )
    event = OutboxEvent.objects.get(aggregate_id=response.data["id"])
    process_event(event.id)
    event.refresh_from_db()
    order = Order.objects.get(id=response.data["id"])
    assert event.status == OutboxEvent.Status.DELIVERED
    assert order.status == Order.Status.SENT
    assert order.crm_external_id.startswith("mock-")


@pytest.mark.django_db
@override_settings(CRM_MODE="disabled", ONEC_BASE_URL="", ONEC_USERNAME="", ONEC_PASSWORD="")
def test_disabled_crm_keeps_event_pending_without_spending_retry(catalog_item):
    variant, _ = catalog_item
    client = APIClient()
    response = client.post(
        "/api/v1/checkout/",
        {
            "contact_name": "Тест",
            "contact_phone": "+77000000000",
            "delivery_address": "Астана, Тестовая 1",
            "lines": [{"variant_id": str(variant.id), "quantity": "1"}],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="checkout-disabled-crm",
        HTTP_X_GUEST_TOKEN=str(uuid.uuid4()),
    )
    event = OutboxEvent.objects.get(aggregate_id=response.data["id"])
    process_event(event.id)
    event.refresh_from_db()
    assert event.status == OutboxEvent.Status.PENDING
    assert event.attempts == 0


@pytest.mark.django_db
def test_b2b_price_and_company_order_visibility(catalog_item):
    variant, _ = catalog_item
    user = User.objects.create_user(email="buyer@example.com", password="safe-pass-123")
    viewer = User.objects.create_user(email="viewer@example.com", password="safe-pass-123")
    company = Company.objects.create(name="B2B клиент")
    CompanyMembership.objects.create(company=company, user=user, role=CompanyMembership.Role.BUYER, can_order=True)
    CompanyMembership.objects.create(company=company, user=viewer, role=CompanyMembership.Role.VIEWER, can_order=False)
    b2b = PriceList.objects.create(code="top", name="Топ клиенты")
    CompanyPriceList.objects.create(company=company, price_list=b2b)
    Price.objects.create(variant=variant, price_list=b2b, amount=Decimal("1000"), fetched_at=variant.created_at)

    buyer_client = APIClient()
    buyer_client.force_authenticate(user)
    created = buyer_client.post(
        "/api/v1/checkout/",
        {
            "company_id": str(company.id),
            "contact_name": "Закупщик",
            "contact_phone": "+77000000000",
            "delivery_address": "Астана, Тестовая 1",
            "lines": [{"variant_id": str(variant.id), "quantity": "1"}],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="b2b-order",
    )
    assert created.status_code == 201, created.data
    assert created.data["total"] == "1000.0000"

    viewer_client = APIClient()
    viewer_client.force_authenticate(viewer)
    detail = viewer_client.get(f"/api/v1/orders/{created.data['id']}/")
    assert detail.status_code == 200


@pytest.mark.django_db
def test_delivery_requires_address_and_saved_address_is_private(catalog_item):
    from apps.accounts.models import Address

    variant, _ = catalog_item
    user = User.objects.create_user(email="address-buyer@example.com", password="safe-pass-123")
    other = User.objects.create_user(email="other-buyer@example.com", password="safe-pass-123")
    address = Address.objects.create(user=user, label="Офис", city="Астана", line="Кабанбай 10")
    foreign = Address.objects.create(user=other, label="Дом", line="Чужой адрес")
    client = APIClient()
    client.force_authenticate(user)
    payload = {"contact_name": "Buyer", "contact_phone": "+77000000000", "lines": [{"variant_id": str(variant.pk), "quantity": "1"}]}
    headers = {"HTTP_IDEMPOTENCY_KEY": "address-order"}
    assert client.post("/api/v1/checkout/", payload, format="json", **headers).status_code == 400
    assert (
        client.post("/api/v1/checkout/", {**payload, "delivery_address_id": str(foreign.pk)}, format="json", **headers).status_code == 400
    )
    response = client.post(
        "/api/v1/checkout/", {**payload, "delivery_address_id": str(address.pk), "delivery_address": "spoofed"}, format="json", **headers
    )
    assert response.status_code == 201, response.data
    assert response.data["delivery_address"] == "Астана, Кабанбай 10"


@pytest.mark.django_db
def test_inactive_company_cannot_checkout_or_use_pricing(catalog_item):
    from apps.catalog.services import get_pricing_context

    variant, _ = catalog_item
    user = User.objects.create_user(email="inactive-buyer@example.com", password="safe-pass-123")
    company = Company.objects.create(name="Disabled", is_active=False)
    CompanyMembership.objects.create(company=company, user=user, can_order=True)
    client = APIClient()
    client.force_authenticate(user)
    response = client.post(
        "/api/v1/checkout/",
        {
            "company_id": str(company.pk),
            "contact_name": "Buyer",
            "contact_phone": "+77000000000",
            "delivery_method": "pickup",
            "lines": [{"variant_id": str(variant.pk), "quantity": "1"}],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="inactive-company",
    )
    assert response.status_code == 400
    with pytest.raises(PermissionError):
        get_pricing_context(user, company.pk)
    assert not Order.objects.exists()


@pytest.mark.django_db
@pytest.mark.parametrize("discount", [-1, 101, 150])
def test_discount_invalid_values_rejected_by_database(catalog_item, discount):
    from django.db import IntegrityError, transaction

    variant, _ = catalog_item
    company = Company.objects.create(name="Discount")
    with pytest.raises(IntegrityError), transaction.atomic():
        CompanyPriceList.objects.create(company=company, price_list=variant.prices.first().price_list, discount_percent=discount)
