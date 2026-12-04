# nStore

Интернет-магазин B2C/B2B: Next.js 16 / React 19, Django REST API, PostgreSQL.
База данных и изображения размещаются на своём VPS. Контент, товары,
пользователи и заявки управляются через Django Admin (`/admin/`).
Встроенной CRM нет. Внешняя CRM подключается сервером через API с ключом.

## Структура

```text
Front/       Next.js: app, src, public, package.json, Dockerfile
Back/        Django: apps, config, manage.py, requirements, Dockerfile, deploy
compose.yaml общий запуск сервисов
```

`Front` и `Back` — независимые приложения в соседних папках.
Команды Docker Compose выполняются из корня репозитория.

## Текущее размещение

Сайт: https://nstore.kz/ — фронтенд и API работают на одном домене.
Старый адрес https://nstore.glasscenter.kg/ перенаправляет на основной домен.
Администрирование: `/admin/`. Сертификат HTTPS обновляется Caddy автоматически.
Панель управления магазином: https://nstore.kz/manage — доступна суперпользователям.
Production-настройки находятся в корневом `.env` с правами `0600` и не входят в Git.

В `/manage` можно искать и редактировать товары, публиковать и скрывать их,
выбирать до 10 хитов продаж, менять розничную цену и задавать ссылку на фото.
Названия, категория, параметры продажи и розничная цена, изменённые вручную,
сохраняются при импорте из 1С. Пустая ручная цена возвращает цену из 1С.
Корпоративные прайсы остаются отдельными. Новые позиции из 1С создаются черновиками.

Раздел обновления позволяет отдельно загрузить каталог, цены, остатки и фото,
запустить полное обновление, приостановить автоматическое расписание и посмотреть
историю. Обновление выполняет Celery worker; одновременно работает одна синхронизация.
Настройки подключения к 1С меняются на сервере, учётные данные в браузер не передаются.

После изменения кода из корня репозитория выполните:

```sh
docker compose up -d --build
```

Для первого администратора выполните `docker compose exec web python manage.py createsuperuser`.
SMTP и внешняя CRM включаются после заполнения их настроек в `.env`.

## Запуск на VPS

Нужны Docker Engine и Compose v2. Домен должен указывать на VPS;
порты 80 и 443 должны быть доступны для Caddy и выдачи HTTPS-сертификата.

```sh
cp .env.example .env
# Заполните домен, Django hosts/CSRF, пароли PostgreSQL и Django secret.
docker compose up -d --build
docker compose exec web python manage.py createsuperuser
```

Миграции и collectstatic выполняются перед запуском Django.
Caddy выдаёт HTTPS-сертификат и проксирует сайт/API. PostgreSQL, Redis,
Django и Next.js не публикуют свои порты наружу. Данные сохраняются в volumes.
Не удаляйте volumes при обновлении; делайте резервные копии БД и media.

```sh
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > backup.sql
docker compose logs --tail=100 web worker frontend
```

Для загрузки каталога из 1С заполните `ONEC_*`, затем:

```sh
docker compose exec web python manage.py sync_onec --dry-run --catalog
docker compose exec web python manage.py sync_onec --catalog --prices --stock --images
```

Новые товары публикуются в Django Admin. Фотографии хранятся на локальном диске.
На чистой базе каталог и блог пусты; главная использует встроенные блоки,
пока блоки не созданы в Admin. Исторические данные из внешних систем не импортируются.

## Внешняя CRM

По умолчанию `CRM_MODE=disabled`: заказы и заявки сохраняются на сайте,
их отправка ждёт настройки. Укажите `CRM_MODE=http`, `CRM_BASE_URL`, `CRM_API_KEY`.
По умолчанию ключ передаётся в `X-API-Key`; заголовок и префикс настраиваются.
Адаптер отправляет `POST /orders` (ожидает JSON с `id`) и `POST /contacts`.
Обе операции передают `Idempotency-Key`. Контракт необходимо сверить с вашей CRM
в `Back/apps/integrations/crm.py`. Ключ не передаётся в браузер.
Локально хранятся только данные сайта и очередь доставки, без CRM-таблиц.

SMTP (`EMAIL_*`) нужен для восстановления пароля. Без настроенного SMTP
письма не отправляются. Профиль и пароль меняются в кабинете.

Локальная разработка и проверки: [Front/docs/NEXT-FSD.md](Front/docs/NEXT-FSD.md).
