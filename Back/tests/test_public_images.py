from io import BytesIO

import httpx
import pytest
from django.core.management import call_command
from PIL import Image

from apps.catalog.models import ProductMedia, ProductVariant
from apps.integrations.management.commands import import_public_images as module
from apps.integrations.management.commands.import_public_images import ProductParser, product_photos


def test_product_parser_uses_exact_product_metadata_not_generic_social_image():
    parser = ProductParser()
    parser.feed('''<meta property="og:image" content="https://example.com/logo.png">
    <script type="application/ld+json">{"@graph":[{"@type":"Organization","image":"logo.png"},{"@type":["Product"],"sku":" SKU-1 ","image":[{"url":"https://example.com/coffee.png"}]}]}</script>''')
    assert parser.products == [{"sku": "SKU-1", "image": "https://example.com/coffee.png"}]


def test_site_cover_is_not_imported_as_a_product_photograph():
    html = '''<script type="application/ld+json">{"@type":"Product","sku":"SKU-1","image":"https://example.com/cover.png"}</script>
    <script type="application/ld+json">{"@type":["Organization","GroceryStore"],"image":"https://example.com/cover.png"}</script>'''
    assert product_photos(html) == []


@pytest.fixture
def public_source(monkeypatch):
    image = BytesIO()
    Image.new("RGB", (32, 24), "blue").save(image, format="PNG")
    calls = []

    def handler(request):
        calls.append(str(request.url))
        assert request.method == "GET"
        assert "authorization" not in request.headers
        if request.url.path == "/sitemap.xml":
            return httpx.Response(200, text='<urlset><url><loc>https://catalog.example/product/coffee</loc></url></urlset>')
        if request.url.path == "/product/coffee":
            return httpx.Response(200, text='<script type="application/ld+json">{"@type":"Product","sku":"SKU-1","image":"https://images.example/coffee.png"}</script>')
        if request.url.path == "/coffee.png":
            return httpx.Response(200, content=image.getvalue(), headers={"Content-Type": "image/png"})
        return httpx.Response(404)

    original = httpx.Client
    monkeypatch.setattr(module.httpx, "Client", lambda **kwargs: original(transport=httpx.MockTransport(handler), **kwargs))
    return calls


@pytest.mark.django_db
def test_public_photos_are_local_idempotent_and_do_not_change_catalog(catalog_item, public_source, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    variant, _stock = catalog_item
    title = variant.product.title
    amount = variant.prices.get().amount
    call_command("import_public_images", sitemap="https://catalog.example/sitemap.xml", workers=1)
    media = ProductMedia.objects.get(variant=variant)
    assert media.external_url == ""
    assert media.is_primary
    with Image.open(media.image.path) as image:
        assert image.format == "WEBP"
    call_command("import_public_images", sitemap="https://catalog.example/sitemap.xml", workers=1)
    assert ProductMedia.objects.filter(variant=variant).count() == 1
    assert public_source.count("https://images.example/coffee.png") == 1
    variant.product.refresh_from_db()
    assert variant.product.title == title
    assert variant.prices.get().amount == amount


@pytest.mark.django_db
def test_public_photo_dry_run_does_not_download_or_store_images(catalog_item, public_source, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    call_command("import_public_images", sitemap="https://catalog.example/sitemap.xml", dry_run=True, workers=1)
    assert not ProductMedia.objects.exists()
    assert "https://images.example/coffee.png" not in public_source


@pytest.mark.django_db
def test_ambiguous_sku_never_receives_another_variants_image(catalog_item, public_source, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    variant, _ = catalog_item
    ProductVariant.objects.create(product=variant.product, source_ref="duplicate", sku=variant.sku, source_name="Another variant")
    call_command("import_public_images", sitemap="https://catalog.example/sitemap.xml", workers=1)
    assert not ProductMedia.objects.exists()
    assert "https://images.example/coffee.png" not in public_source
