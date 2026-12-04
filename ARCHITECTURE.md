# Архитектура NSTORE

Проект разделён на два приложения:

- `Front/` — Next.js App Router, TypeScript, TanStack Query и FSD;
- `Back/` — Django, Django REST Framework, PostgreSQL/SQLite и Celery.

Публичный HTTP-контракт находится под `/api/v1/`. Next.js проксирует API и media Django, поэтому браузер работает с одним origin.

## Каталог

Серверный товарный каталог принадлежит `Back/apps/catalog`. Публичное карточное представление использует `Front/src/entities/catalog` и `Front/src/features/shopping`.

Облегчённый табличный прайс кабинета — отдельное представление того же пользовательского сценария, но не `iframe` и не самостоятельное приложение:

- React UI: `Front/src/features/cabinet-catalog`;
- утверждённые строки и изображения: `catalog-data.json`;
- серверный реестр названий и цен: `Back/apps/catalog/curated_catalog.json`.

Новые строки имеют стабильный `cc_*` ID. Числовые ID разрешены сервером только для совместимости со старыми заказами. Браузер отправляет ID и количество; название и цена всегда определяются backend.

## Заказы

Владелец модели заказа — `Back/apps/orders`.

```text
UI -> POST /api/v1/checkout/ или /api/v1/catalog-invoice/
   -> serializer (transport validation)
   -> service (доступ, цена, количество, snapshot)
   -> Order + OrderLine + IdempotencyKey
   -> invoice (производный документ, ошибка не откатывает заказ)
   -> outbox -> CRM
```

Frontend-домен и query keys находятся в `Front/src/entities/order`. Сопоставление старого заказа с актуальным каталогом принадлежит feature-слою shopping, потому что соединяет две сущности.

`OrderLine` хранит исторические название, SKU, единицу и цену. История всегда отображает snapshot, а повтор заказа заново сопоставляет актуальный товар. Отсутствующий товар остаётся видимым в истории, но не добавляется в корзину.

## Кабинет

Маршрут: `Front/app/cabinet/[[...section]]/page.tsx`. Компоновка и координация разделов: `Front/src/views/cabinet`.

Разделы синхронизированы с `?tab=`. Серверные данные хранятся в React Query, корзина — локально. Заказы используют `orderKeys`; ручные строковые ключи для истории запрещены.

## Границы

Направление импортов Front: `app -> views -> widgets -> features -> entities -> shared`. Между разными slices одного слоя нет прямых глубоких импортов. Проверка: `npm run check:architecture`.

Backend: view принимает HTTP, serializer валидирует DTO, service выполняет бизнес-операцию, model хранит состояние. Клиентским значениям цены, названия, наличия и прав компании доверять нельзя.

## Проверки

```bash
cd Front
npm run typecheck
npm run check:architecture
npm run test:catalog

cd ../Back
.venv/bin/pytest -q
.venv/bin/ruff check apps tests
```

Для Front требуется Node.js 22.14+. Python-зависимости устанавливаются из `Back/requirements/dev.txt`.
