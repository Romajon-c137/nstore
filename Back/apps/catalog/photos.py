from django.db.models import Exists, OuterRef

from .models import ProductMedia


def usable_photos():
    """Empty media records are placeholders, not product photographs."""
    return ProductMedia.objects.exclude(image="", external_url="")


def product_has_photo():
    return Exists(usable_photos().filter(variant__product_id=OuterRef("pk")))


def variant_has_photo():
    return Exists(usable_photos().filter(variant_id=OuterRef("pk")))
