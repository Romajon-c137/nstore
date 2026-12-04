import json
from dataclasses import dataclass
from decimal import Decimal
from functools import lru_cache
from pathlib import Path


@dataclass(frozen=True)
class CuratedCatalogItem:
    id: str
    legacy_id: str
    title: str
    unit_price: Decimal


@lru_cache(maxsize=1)
def _catalog_indexes():
    payload = json.loads(Path(__file__).with_name("curated_catalog.json").read_text(encoding="utf-8"))
    items = tuple(
        CuratedCatalogItem(
            id=item["id"],
            legacy_id=item["legacyId"],
            title=item["title"],
            unit_price=Decimal(str(item["unitPrice"])),
        )
        for item in payload["items"]
    )
    by_id = {item.id: item for item in items}
    by_legacy_id = {item.legacy_id: item for item in items}
    return by_id, by_legacy_id


def get_curated_item(item_id: str) -> CuratedCatalogItem:
    by_id, by_legacy_id = _catalog_indexes()
    item = by_id.get(item_id) or by_legacy_id.get(item_id)
    if not item:
        raise ValueError("Строка кабинетного каталога не найдена")
    return item
