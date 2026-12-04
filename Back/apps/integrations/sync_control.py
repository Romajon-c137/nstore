from datetime import timedelta

import httpx
from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone

from apps.catalog.models import CatalogControl

from .models import SyncRun
from .onec import OneCClient
from .onec_sync import OneCSyncService

PARTS = ("catalog", "prices", "stock", "images")


class SyncBusy(Exception):
    pass


def locked_control():
    CatalogControl.objects.get_or_create(pk=1)
    return CatalogControl.objects.select_for_update().get(pk=1)


@transaction.atomic
def request_sync(parts, *, user=None, automatic=False, dry_run=False):
    control = locked_control()
    if automatic and (not settings.ONEC_SYNC_ENABLED or not control.automatic_sync_enabled):
        return None
    # Celery hard-stops this job after 16 minutes. A lost worker must not block
    # future runs forever; give the stopped job a further two-minute grace.
    if control.active_sync_id:
        active = SyncRun.objects.filter(pk=control.active_sync_id).first()
        if active and active.status in {SyncRun.Status.QUEUED, SyncRun.Status.RUNNING}:
            if active.started_at > timezone.now() - timedelta(minutes=18):
                raise SyncBusy("Обновление из 1С уже выполняется или ожидает запуска")
            active.status = SyncRun.Status.FAILED
            active.error = "Превышено время ожидания обновления. Можно запустить его повторно."
            active.finished_at = timezone.now()
            active.save(update_fields=["status", "error", "finished_at", "updated_at"])
    run = SyncRun.objects.create(
        kind="onec_dry_run" if dry_run else "onec_auto" if automatic else "onec_manual",
        status=SyncRun.Status.QUEUED, requested_parts=list(parts), requested_by=user,
    )
    control.active_sync = run
    control.save(update_fields=["active_sync"])
    return run


def fail_sync(run_id, message):
    with transaction.atomic():
        control = locked_control()
        SyncRun.objects.filter(pk=run_id).update(status=SyncRun.Status.FAILED, error=message, finished_at=timezone.now())
        if control.active_sync_id == run_id:
            control.active_sync = None
            control.save(update_fields=["active_sync"])


def execute_sync(run_id, *, dry_run=False):
    with transaction.atomic():
        control = locked_control()
        run = SyncRun.objects.select_for_update().get(pk=run_id)
        if control.active_sync_id != run.id or run.status != SyncRun.Status.QUEUED:
            return
        run.status = SyncRun.Status.RUNNING
        run.started_at = timezone.now()
        run.save(update_fields=["status", "started_at", "updated_at"])
    client = None
    advisory_lock = False
    try:
        if connection.vendor == "postgresql":
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_try_advisory_lock(%s)", [73510201])
                advisory_lock = cursor.fetchone()[0]
            if not advisory_lock:
                raise SyncBusy("Предыдущее обновление ещё выполняется. Повторите запуск позже.")
        client = OneCClient()
        service = OneCSyncService(client, dry_run=dry_run)
        stages = [("reference_data", service.reference_data)]
        for part in run.requested_parts:
            if part == "catalog":
                stages.append(("categories", service.categories))
            stages.append((part, getattr(service, part)))
        for name, operation in stages:
            run.counters[name] = operation()
            run.save(update_fields=["counters", "updated_at"])
        run.status = SyncRun.Status.SUCCEEDED
    except Exception as exc:
        run.status = SyncRun.Status.FAILED
        # Source exceptions may contain connection URLs. Do not expose them in
        # the browser or write credentials into the synchronization journal.
        if isinstance(exc, SyncBusy):
            run.error = str(exc)
        elif isinstance(exc, httpx.TimeoutException):
            run.error = "1С не ответила вовремя. Повторите обновление позже."
        elif isinstance(exc, httpx.HTTPStatusError):
            run.error = f"1С вернула HTTP {exc.response.status_code}. Проверьте подключение и права доступа."
        else:
            run.error = "Не удалось завершить обновление из 1С. Проверьте подключение и данные источника."
    finally:
        if client:
            try:
                client.close()
            except Exception:
                pass
        if advisory_lock:
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_advisory_unlock(%s)", [73510201])
        run.finished_at = timezone.now()
        run.save(update_fields=["status", "error", "finished_at", "updated_at"])
        with transaction.atomic():
            control = locked_control()
            if control.active_sync_id == run.id:
                control.active_sync = None
                control.save(update_fields=["active_sync"])
    return run
