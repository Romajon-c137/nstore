from django.core.management.base import BaseCommand, CommandError

from apps.integrations.models import SyncRun
from apps.integrations.sync_control import PARTS, SyncBusy, execute_sync, request_sync


class Command(BaseCommand):
    help = 'Обновляет каталог из 1С без изменения данных в 1С'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true')
        for part in PARTS:
            parser.add_argument('--' + part, action='store_true')

    def handle(self, *args, **options):
        parts = [part for part in PARTS if options[part]] or list(PARTS)
        try:
            run = request_sync(parts, dry_run=options['dry_run'])
        except SyncBusy as exc:
            raise CommandError(str(exc)) from exc
        result = execute_sync(run.id, dry_run=options['dry_run'])
        if result is None or result.status != SyncRun.Status.SUCCEEDED:
            raise CommandError(result.error if result else 'Задача не запущена')
        self.stdout.write(self.style.SUCCESS(str(result.counters)))
