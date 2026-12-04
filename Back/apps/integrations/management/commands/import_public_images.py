"""Copy photographs from a public product sitemap into local Django storage."""
from __future__ import annotations

import hashlib
import json
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree

import httpx
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand, CommandError

from apps.catalog.models import ProductMedia, ProductVariant
from apps.integrations.onec_sync import _compressed_webp


class ProductParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.collecting = False
        self.parts = []
        self.products = []
        self.brand_images = set()

    def handle_starttag(self, tag, attrs):
        if tag == "script" and dict(attrs).get("type", "").lower() == "application/ld+json":
            self.collecting = True
            self.parts = []

    def handle_data(self, data):
        if self.collecting:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag != "script" or not self.collecting:
            return
        self.collecting = False
        try:
            self.read_nodes(json.loads("".join(self.parts)))
        except (ValueError, TypeError):
            return

    def read_nodes(self, value):
        if isinstance(value, list):
            for node in value:
                self.read_nodes(node)
        elif isinstance(value, dict):
            types = value.get("@type", [])
            type_names = [types] if isinstance(types, str) else types
            if isinstance(type_names, list) and set(type_names) & {"Organization", "LocalBusiness", "GroceryStore"}:
                image = value.get("image")
                if isinstance(image, str):
                    self.brand_images.add(image)
            if types == "Product" or isinstance(types, list) and "Product" in types:
                images = value.get("image") or []
                images = images if isinstance(images, list) else [images]
                image = images[0] if images else ""
                if isinstance(image, dict):
                    image = image.get("url") or image.get("contentUrl") or ""
                sku = str(value.get("sku") or value.get("mpn") or "").strip()
                if sku and isinstance(image, str) and image:
                    self.products.append({"sku": sku, "image": image})
            if "@graph" in value:
                self.read_nodes(value["@graph"])


def product_photos(html):
    parser = ProductParser()
    parser.feed(html)
    return [product for product in parser.products if product["image"] not in parser.brand_images]


def download_bytes(client, url, *, max_bytes):
    if urlsplit(url).scheme != "https":
        raise ValueError("Источник должен использовать HTTPS")
    with client.stream("GET", url) as response:
        response.raise_for_status()
        if int(response.headers.get("content-length") or 0) > max_bytes:
            raise ValueError("Превышен допустимый размер файла")
        content = bytearray()
        for chunk in response.iter_bytes():
            content.extend(chunk)
            if len(content) > max_bytes:
                raise ValueError("Превышен допустимый размер файла")
        return bytes(content)


class Command(BaseCommand):
    help = "Копирует фото из JSON-LD публичных карточек товаров по точному совпадению SKU; хранит локально"

    def add_arguments(self, parser):
        parser.add_argument("--sitemap", required=True)
        parser.add_argument("--workers", type=int, default=6)
        parser.add_argument("--limit", type=int, default=0)
        parser.add_argument("--dry-run", action="store_true")

    def handle(self, *args, **options):
        variants = list(ProductVariant.objects.exclude(sku="").select_related("product"))
        counts = Counter(variant.sku.strip() for variant in variants)
        by_sku = {variant.sku.strip(): variant for variant in variants if counts[variant.sku.strip()] == 1}
        known = {
            media.source_ref for media in ProductMedia.objects.filter(source_ref__startswith="public-")
            if media.image and default_storage.exists(media.image.name)
        }
        workers = max(1, min(options["workers"], 8))
        counters = Counter()
        seen = set()
        with httpx.Client(timeout=httpx.Timeout(30, connect=15), follow_redirects=True,
                          limits=httpx.Limits(max_connections=workers, max_keepalive_connections=workers),
                          headers={"User-Agent": "NstorePhotoMigration/1.0"}) as client:
            try:
                xml = download_bytes(client, options["sitemap"], max_bytes=8 * 1024 * 1024)
                root = ElementTree.fromstring(xml)
            except (ValueError, httpx.HTTPError, ElementTree.ParseError) as exc:
                raise CommandError(f"Не удалось прочитать sitemap: {type(exc).__name__}") from exc
            host = urlsplit(options["sitemap"]).hostname.removeprefix("www.")
            urls = list(dict.fromkeys(
                node.text.strip() for node in root.iter() if node.tag.rsplit("}", 1)[-1] == "loc" and node.text
                and urlsplit(node.text.strip()).hostname.removeprefix("www.") == host
                and urlsplit(node.text.strip()).path.startswith("/product/")
            ))
            if options["limit"]:
                urls = urls[:options["limit"]]
            self.stdout.write(f"Карточек источника: {len(urls)}; уникальных SKU в локальной базе: {len(by_sku)}")

            def fetch(url):
                html = download_bytes(client, url, max_bytes=2 * 1024 * 1024).decode("utf-8", errors="replace")
                for product in product_photos(html):
                    variant = by_sku.get(product["sku"])
                    if not variant:
                        continue
                    source_ref = "public-" + hashlib.sha256(variant.source_ref.encode()).hexdigest()[:32]
                    if source_ref in known:
                        return "skipped", variant, source_ref, None
                    if options["dry_run"]:
                        return "matched", variant, source_ref, None
                    image = download_bytes(client, urljoin(url, product["image"]), max_bytes=20 * 1024 * 1024)
                    webp = _compressed_webp(image, max_side=settings.ONEC_IMAGE_MAX_SIDE, quality=settings.ONEC_IMAGE_WEBP_QUALITY)
                    return "downloaded", variant, source_ref, webp
                return "no_match", None, None, None

            with ThreadPoolExecutor(max_workers=workers) as pool:
                futures = [pool.submit(fetch, url) for url in urls]
                for index, future in enumerate(as_completed(futures), start=1):
                    try:
                        status, variant, source_ref, data = future.result()
                        if status != "downloaded":
                            counters[status] += 1
                        elif source_ref not in seen:
                            path = f"products/public/{source_ref}.webp"
                            # Never delete the previous image before its replacement is saved.
                            saved = default_storage.save(path, ContentFile(data))
                            ProductMedia.objects.update_or_create(source_ref=source_ref, defaults={
                                "variant": variant, "image": saved, "external_url": "",
                                "alt_text": variant.source_name[:255], "sort_order": 0,
                                "is_primary": not variant.media.exclude(source_ref=source_ref).exists(),
                            })
                            counters["imported"] += 1
                            seen.add(source_ref)
                    except (ValueError, OSError, httpx.HTTPError) as exc:
                        counters["failed"] += 1
                        if counters["failed"] <= 10:
                            self.stderr.write(f"Пропущена карточка: {type(exc).__name__}")
                    if index % 100 == 0:
                        self.stdout.write(f"Обработано {index}/{len(urls)}: {dict(counters)}")
        self.stdout.write(self.style.SUCCESS(f"Готово: {dict(counters)}"))
