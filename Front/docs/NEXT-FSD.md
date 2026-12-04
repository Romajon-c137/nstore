# Разработка

Фронтенд находится в `Front/`, Django — в `Back/`.

Node.js 22.14+, Python 3.12+ (Docker использует Python 3.13).

Из корня репозитория:

```sh
cd Front
npm ci
cp .env.example .env.local
```

Для локального Next.js в `.env.local` укажите `DJANGO_API_ORIGIN=http://127.0.0.1:8000`.
Для разработки без API можно включить `NEXT_PUBLIC_CATALOG_SOURCE=demo`;
он заменяет только каталог. Авторизация, кабинет, блог и заявки требуют Django.

```sh
# В отдельном терминале, из корня репозитория:
cd Back
python3 -m venv .venv
.venv/bin/pip install -r requirements/dev.txt
.venv/bin/python manage.py migrate
.venv/bin/python manage.py createsuperuser
.venv/bin/python manage.py runserver
```

Без `POSTGRES_HOST` Django использует SQLite исключительно для локальной разработки.
Django не читает `.env` автоматически; передайте переменные через окружение.
В production Compose читает корневой `.env`. Для локального восстановления паролей
задайте `EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend`.

```sh
npm run dev
npm run typecheck
npm run check:architecture
npm run build
npm run test:catalog
# Из Back:
.venv/bin/pytest
```

Все команды npm выполняются из `Front/`, команды Python — из `Back/`.
Для второго терминала переходите в `Back/` из корня репозитория.

Слои внутри `Front/`: `app/` (маршруты), `src/app` (провайдеры и стили), `views`, `widgets`,
`features`, `entities`, `shared`. Импорты направлены вниз; внешние потребители
используют `index.ts` слайса. Серверный каталог экспортируется через `server.ts`.
Django обслуживает `/api/v1/`, `/admin/`, `/media/` и `/static/`.

Табличный каталог кабинета находится в `src/features/cabinet-catalog`. Он
отрисовывается React без iframe, но сохраняет утверждённую геометрию прайс-листа.
Браузер передаёт backend только стабильный ID строки и количество; название и
цена берутся из `Back/apps/catalog/curated_catalog.json`. Старой HTML-версии и
публичного iframe в проекте больше нет.

В браузере: корзина, избранное и настройки интерфейса. На сервере:
аккаунты, компании покупателей, адреса, каталог, цены, заказы, блог,
блоки главной, заявки и очередь отправки во внешнюю CRM.

Browser-проверка: соберите с `NEXT_PUBLIC_CATALOG_SOURCE=demo`, запустите
Next.js на порту 3100 и локальный Django на 8000, выполните `npm run test:browser`.
Нужен Chrome/Chromium (`CHROME_PATH`). Проверка использует синтетический каталог.
