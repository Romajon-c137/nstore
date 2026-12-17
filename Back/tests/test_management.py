from decimal import Decimal
from unittest.mock import Mock

import pytest
from django.db import IntegrityError, transaction
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import Address, Company, CompanyMembership, User
from apps.catalog.models import CatalogControl, Product, ProductMedia, ProductVariant
from apps.catalog.slugs import variant_storefront_slug
from apps.integrations.models import SyncRun
from apps.integrations.onec_sync import OneCSyncService
from apps.integrations.sync_control import SyncBusy, execute_sync, request_sync
from apps.orders.models import Order, OrderLine


@pytest.fixture
def catalog_item(catalog_item):
    ProductMedia.objects.create(variant=catalog_item[0], external_url="https://images.example/coffee.webp")
    return catalog_item


@pytest.fixture
def manager(db):
    user = User.objects.create_superuser(email="manager@example.com", password="correct-horse-123")
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.mark.django_db
@pytest.mark.parametrize("endpoint", ["overview/", "products/", "customers/", "sync/"])
def test_management_denies_guests_and_staff(endpoint):
    client = APIClient()
    assert client.get("/api/v1/manage/" + endpoint).status_code == 403
    user = User.objects.create_user(email="staff@example.com", password="test-password-123", is_staff=True)
    client.force_authenticate(user)
    assert client.get("/api/v1/manage/" + endpoint).status_code == 403
    assert client.post("/api/v1/manage/sync/", {"parts": ["catalog"]}, format="json").status_code == 403


def test_management_sees_drafts_without_exposing_them_publicly(manager, catalog_item):
    variant, _ = catalog_item
    Product.objects.create(title="Черновик", slug="draft")
    response = manager.get("/api/v1/manage/products/")
    assert response.status_code == 200
    assert response.data["count"] == 2
    public = APIClient().get("/api/v1/catalog/products/")
    assert public.data["count"] == 1
    assert "raw_source" not in response.data["results"][0]["variants"][0]


def test_management_hit_limit_is_enforced_by_api_and_database(manager, catalog_item):
    variant, _ = catalog_item
    for i in range(1, 11):
        Product.objects.create(title=f"Хит {i}", slug=f"hit-{i}", hit_slot=i)
    url = f"/api/v1/manage/products/{variant.product_id}/"
    assert manager.patch(url, {"is_hit": True}, format="json").status_code == 400
    first = Product.objects.get(hit_slot=1)
    assert manager.patch(f"/api/v1/manage/products/{first.pk}/", {"is_hit": False}, format="json").status_code == 200
    response = manager.patch(url, {"is_hit": True}, format="json")
    assert response.status_code == 200
    assert response.data["hit_slot"] == 1
    assert Product.objects.filter(hit_slot__isnull=False).count() == 10
    with pytest.raises(IntegrityError), transaction.atomic():
        Product.objects.create(title="Invalid slot", slug="invalid-slot", hit_slot=11)


def test_hidden_product_disappears_from_catalog_and_lookup(manager, catalog_item):
    variant, _ = catalog_item
    slug = variant_storefront_slug(variant)
    url = f"/api/v1/manage/products/{variant.product_id}/"
    assert manager.patch(url, {"status": "archived"}, format="json").status_code == 200
    public = APIClient()
    assert public.get("/api/v1/catalog/products/").data["count"] == 0
    assert public.get("/api/v1/catalog/products/lookup/", {"slug": slug}).status_code == 404
    assert manager.patch(url, {"status": "published"}, format="json").status_code == 200
    assert public.get("/api/v1/catalog/products/").data["count"] == 1


def test_display_edits_hit_and_retail_override_reach_storefront_and_checkout(manager, catalog_item):
    variant, _ = catalog_item
    old_slug = variant_storefront_slug(variant)
    response = manager.patch(f"/api/v1/manage/products/{variant.product_id}/", {
        "title": "Название для сайта", "description": "Наше описание", "is_hit": True,
        "variants": [{"id": str(variant.pk), "retail_price_override": "1700.50"}],
    }, format="json")
    assert response.status_code == 200, response.data
    product = APIClient().get("/api/v1/catalog/products/lookup/", {"slug": old_slug}).data
    assert product["hit_slot"] == 1
    assert product["variants"][0]["source_name"] == "Название для сайта"
    assert product["variants"][0]["storefront_slug"] == old_slug
    assert Decimal(str(product["variants"][0]["price"]["amount"])) == Decimal("1700.50")
    order = manager.post("/api/v1/checkout/", {
        "contact_name": "Менеджер", "contact_phone": "+77000000000", "delivery_method": "pickup",
        "lines": [{"variant_id": str(variant.pk), "quantity": "1"}],
    }, format="json", HTTP_IDEMPOTENCY_KEY="management-price-test")
    assert order.status_code == 201
    assert Decimal(order.data["total"]) == Decimal("1700.50")
    assert order.data["lines"][0]["title"] == "Название для сайта"
    assert manager.patch(f"/api/v1/manage/products/{variant.product_id}/", {"variants": [{"id": str(variant.pk), "retail_price_override": None}]}, format="json").status_code == 200
    variant.refresh_from_db()
    assert variant.retail_price_override is None


def test_edit_rejects_negative_prices_steps_and_foreign_variants(manager, catalog_item):
    variant, _ = catalog_item
    other = Product.objects.create(title="Другой", slug="other")
    foreign = ProductVariant.objects.create(product=other, source_ref="foreign", source_name="Foreign")
    url = f"/api/v1/manage/products/{variant.product_id}/"
    for data in [{"id": str(variant.pk), "qty_step": "0"}, {"id": str(variant.pk), "retail_price_override": "-1"}, {"id": str(foreign.pk), "display_name": "Exploit"}]:
        assert manager.patch(url, {"variants": [data]}, format="json").status_code == 400


def test_sync_preserves_manual_catalog_fields_and_visibility(manager, catalog_item):
    variant, _ = catalog_item
    url = f"/api/v1/manage/products/{variant.product_id}/"
    manager.patch(url, {"title": "Название сайта", "status": "archived", "is_hit": True, "variants": [{"id": str(variant.pk), "qty_step": "6", "min_qty": "6", "retail_price_override": "2000"}]}, format="json")
    source = Mock()
    source.pages.return_value = [[{"Ref_Key": variant.source_ref, "Description": "Новое название 1С", "Артикул": "NEW-SKU", "Parent_Key": "none"}]]
    result = OneCSyncService(source).catalog()
    variant.refresh_from_db()
    variant.product.refresh_from_db()
    assert result["updated"] == 1
    assert variant.source_name == "Новое название 1С"
    assert variant.sku == "NEW-SKU"
    assert variant.qty_step == 6
    assert variant.min_qty == 6
    assert variant.retail_price_override == 2000
    assert variant.product.title == "Название сайта"
    assert variant.product.status == "archived"
    assert variant.product.hit_slot == 1


@override_settings(ONEC_BASE_URL="https://example.invalid/", ONEC_USERNAME="user", ONEC_PASSWORD="secret")
def test_sync_queues_one_job_and_blocks_duplicate(manager, monkeypatch):
    enqueue = Mock()
    monkeypatch.setattr("apps.catalog.management_api.run_onec_sync.delay", enqueue)
    response = manager.post("/api/v1/manage/sync/", {"parts": ["catalog", "stock"]}, format="json")
    assert response.status_code == 202
    enqueue.assert_called_once_with(response.data["id"])
    run = SyncRun.objects.get(pk=response.data["id"])
    assert run.status == "queued"
    assert manager.post("/api/v1/manage/sync/", {"parts": ["prices"]}, format="json").status_code == 409


@override_settings(ONEC_BASE_URL="https://example.invalid/", ONEC_USERNAME="user", ONEC_PASSWORD="secret")
def test_broker_failure_marks_run_failed_and_releases_slot(manager, monkeypatch):
    monkeypatch.setattr("apps.catalog.management_api.run_onec_sync.delay", Mock(side_effect=RuntimeError("private broker URL")))
    response = manager.post("/api/v1/manage/sync/", {"parts": ["stock"]}, format="json")
    assert response.status_code == 503
    assert CatalogControl.objects.get(pk=1).active_sync_id is None
    assert SyncRun.objects.get().status == "failed"
    assert "private" not in str(response.data)


def test_sync_execution_records_stages_and_releases_lock(manager, monkeypatch):
    client = Mock()
    service = Mock()
    service.reference_data.return_value = {"units": 5}
    service.stock.return_value = {"updated": 7}
    monkeypatch.setattr("apps.integrations.sync_control.OneCClient", Mock(return_value=client))
    monkeypatch.setattr("apps.integrations.sync_control.OneCSyncService", Mock(return_value=service))
    run = request_sync(["stock"])
    result = execute_sync(run.pk)
    assert result.status == "succeeded"
    assert result.counters["stock"]["updated"] == 7
    assert CatalogControl.objects.get(pk=1).active_sync_id is None
    assert execute_sync(run.pk) is None
    service.stock.assert_called_once()


@override_settings(ONEC_SYNC_ENABLED=True)
def test_auto_sync_can_be_paused_without_disabling_manual_run(manager):
    response = manager.patch("/api/v1/manage/overview/", {"automatic_sync_enabled": False}, format="json")
    assert response.status_code == 200
    assert request_sync(["stock"], automatic=True) is None
    assert request_sync(["stock"]) is not None
    with pytest.raises(SyncBusy):
        request_sync(["catalog"])


def test_management_mutations_require_csrf(catalog_item):
    User.objects.create_superuser(email="csrf-manager@example.com", password="correct-horse-123")
    client = APIClient(enforce_csrf_checks=True)
    client.login(email="csrf-manager@example.com", password="correct-horse-123")
    response = client.patch(f"/api/v1/manage/products/{catalog_item[0].product_id}/", {"is_hit": True}, format="json")
    assert response.status_code == 403


def test_photo_first_ordering_and_publication_guard(manager, catalog_item):
    variant, _ = catalog_item
    no_photo = Product.objects.create(title="ААА без фото", slug="without-photo")
    ProductVariant.objects.create(product=no_photo, source_ref="without-photo", source_name=no_photo.title)
    for ordering in ["title", "-title", "updated_at"]:
        result = manager.get("/api/v1/manage/products/", {"ordering": ordering}).data["results"]
        assert result[0]["id"] == str(variant.product_id)
        assert result[0]["has_photo"] is True
        assert result[-1]["has_photo"] is False
    assert manager.patch(f"/api/v1/manage/products/{no_photo.pk}/", {"status": "published"}, format="json").status_code == 400
    assert manager.get("/api/v1/manage/products/", {"has_photo": "0"}).data["count"] == 1


def test_management_pagination_sizes(manager):
    Product.objects.bulk_create([Product(title=f"Pagination {i:03}", slug=f"pagination-{i}") for i in range(105)])
    for size in [20, 50, 100]:
        response = manager.get("/api/v1/manage/products/", {"page_size": size})
        assert response.status_code == 200
        assert len(response.data["results"]) == size
        assert response.data["count"] == 105
    assert len(manager.get("/api/v1/manage/products/").data["results"]) == 20


def test_management_customer_list_and_detail_include_cabinet_data(manager):
    customer = User.objects.create_user(email="client@example.com", password="safe-password-123", first_name="Айгуль", last_name="Садыкова", phone="+77010000000")
    company = Company.objects.create(name="ТОО Клиент", bin="123456789012")
    CompanyMembership.objects.create(user=customer, company=company, role="owner")
    address = Address.objects.create(user=customer, company=company, label="Офис", city="Алматы", line="Абая, 10", comment="2 этаж", is_default=True)
    order = Order.objects.create(number="WEB-CLIENT-1", buyer=customer, company=company, status="sent", subtotal="1500", total="1500", contact_name="Айгуль", contact_phone=customer.phone, contact_email=customer.email, delivery_address=f"{address.city}, {address.line}", crm_external_id="crm-42")
    OrderLine.objects.create(order=order, source_ref="source-1", sku="SKU-1", title="Кофе", unit="шт", quantity="2", unit_price="750", line_total="1500", availability="sufficient", snapshot={"source": "cabinet"})

    response = manager.get("/api/v1/manage/customers/", {"search": "Абая"})
    assert response.status_code == 200
    assert response.data["count"] == 1
    assert response.data["results"][0]["orders_count"] == 1
    assert Decimal(response.data["results"][0]["orders_total"]) == Decimal("1500")
    detail = manager.get(f"/api/v1/manage/customers/{customer.pk}/")
    assert detail.status_code == 200
    assert detail.data["addresses"][0]["comment"] == "2 этаж"
    assert detail.data["companies"][0]["bin"] == company.bin
    assert detail.data["orders"][0]["lines"][0]["snapshot"] == {"source": "cabinet"}
    assert "password" not in detail.data
    invoice = detail.data["orders"][0]["invoice_url"]
    assert APIClient().get(invoice).status_code == 403
    assert manager.get(invoice.replace(str(customer.pk), str(company.pk))).status_code == 404
    assert manager.get(invoice).status_code == 200


def test_management_customers_exclude_manager_accounts(manager):
    User.objects.create_user(email="customer@example.com", password="safe-password-123")
    response = manager.get("/api/v1/manage/customers/")
    assert response.status_code == 200
    assert [row["email"] for row in response.data["results"]] == ["customer@example.com"]


@pytest.mark.django_db(transaction=True)
def test_concurrent_hit_selection_cannot_exceed_ten():
    from concurrent.futures import ThreadPoolExecutor

    from django.db import close_old_connections, connection
    if connection.vendor != "postgresql":
        pytest.skip("Row-lock concurrency requires PostgreSQL")
    user = User.objects.create_superuser(email="concurrent@example.com", password="safe-password-123")
    products = [Product.objects.create(title=f"Concurrent {i}", slug=f"concurrent-{i}") for i in range(12)]

    def select(pk):
        try:
            client = APIClient()
            client.force_authenticate(user)
            return client.patch(f"/api/v1/manage/products/{pk}/", {"is_hit": True}, format="json").status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=6) as pool:
        statuses = list(pool.map(select, [p.pk for p in products]))
    assert statuses.count(200) == 10
    assert statuses.count(400) == 2
    assert Product.objects.filter(hit_slot__isnull=False).count() == 10


@pytest.mark.django_db(transaction=True)
def test_postgres_advisory_lock_prevents_overlap_after_stale_run(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor

    from django.db import close_old_connections, connection
    if connection.vendor != "postgresql":
        pytest.skip("Advisory locks require PostgreSQL")
    connect = Mock()
    monkeypatch.setattr("apps.integrations.sync_control.OneCClient", connect)
    run = request_sync(["stock"])
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_lock(%s)", [73510201])
    try:
        def execute():
            try:
                return execute_sync(run.pk).status
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=1) as pool:
            assert pool.submit(execute).result(timeout=15) == "failed"
        connect.assert_not_called()
    finally:
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_unlock(%s)", [73510201])


def test_promotions_limit_price_and_storefront(manager, catalog_item):
    from apps.catalog.models import Product
    from apps.catalog.services import resolve_price
    variant, _ = catalog_item
    url = f'/api/v1/manage/products/{variant.product_id}/'
    assert manager.patch(url, {'promotion_price':'1600'},format='json').status_code == 400
    response = manager.patch(url, {'promotion_price':'1200'},format='json')
    assert response.status_code == 200, response.data
    variant.product.refresh_from_db()
    price = resolve_price(variant)
    assert price.amount == Decimal('1200')
    assert price.old_amount == Decimal('1500')
    assert manager.get('/api/v1/manage/products/?promotions=1').data['count'] == 1
    for slot in range(2,6):
        Product.objects.create(title=f'Promotion {slot}',slug=f'promo-{slot}',promotion_slot=slot,promotion_price=10)
    assert manager.patch(url, {'promotion_price':None},format='json').status_code == 200
    assert manager.patch(url, {'promotion_price':'1100'},format='json').status_code == 200
    assert Product.objects.filter(promotion_slot__isnull=False).count() == 5
    variant.product.refresh_from_db()
    assert resolve_price(variant).amount == Decimal('1100')
