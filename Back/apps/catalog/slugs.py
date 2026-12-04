TRANSLIT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh", "з": "z",
    "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r",
    "с": "s", "т": "t", "у": "u", "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
}


def storefront_slug(value):
    transliterated = "".join(TRANSLIT.get(char, char) for char in (value or "").lower())
    result = []
    separator = False
    for char in transliterated:
        if char.isascii() and char.isalnum():
            result.append(char)
            separator = False
        elif result and not separator:
            result.append("-")
            separator = True
    return "".join(result).strip("-")[:80]


def variant_storefront_slug(variant):
    name = storefront_slug(variant.source_name or variant.product.title)
    sku = storefront_slug(variant.sku)
    return f"{name}-{sku}" if sku else name
