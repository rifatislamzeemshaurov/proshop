from contextlib import contextmanager

from django.conf import settings
from django.contrib.auth.models import User
from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import connection

from base.auth import find_user
from base.models import Product

LOCK_ID = 7203118  # any fixed number; identifies this job among PostgreSQL advisory locks


@contextmanager
def only_one_at_a_time():
    """Several containers may start together; let them take turns."""
    if connection.vendor != 'postgresql':
        yield
        return
    with connection.cursor() as cursor:
        cursor.execute('SET statement_timeout = 0')  # a migration may take longer than a web request
        cursor.execute('SELECT pg_advisory_lock(%s)', [LOCK_ID])
    try:
        yield
    finally:
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_advisory_unlock(%s)', [LOCK_ID])


class Command(BaseCommand):
    help = 'Migrates the database, then adds the starter catalog and first admin if missing. Safe to run every start.'

    def handle(self, *args, **options):
        with only_one_at_a_time():
            call_command('migrate', interactive=False, verbosity=options['verbosity'])
            if settings.CACHES['default']['BACKEND'].endswith('DatabaseCache'):
                call_command('createcachetable', verbosity=0)
            if not Product.objects.exists():
                call_command('loaddata', 'catalog', verbosity=options['verbosity'])
            self.create_first_admin()

    def create_first_admin(self):
        email, password = settings.FIRST_ADMIN_EMAIL.strip().lower(), settings.FIRST_ADMIN_PASSWORD
        if not email or not password or User.objects.filter(is_superuser=True).exists():
            return
        if find_user(email):
            self.stderr.write('ADMIN_EMAIL belongs to an existing customer account; no admin was created.')
            return
        User.objects.create_superuser(username=email, email=email, password=password, first_name='Admin')
        self.stdout.write('Created the first admin account.')
