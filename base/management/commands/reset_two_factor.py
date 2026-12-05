from django.core.management.base import BaseCommand, CommandError

from base.auth import find_user
from base.models import TwoFactor


class Command(BaseCommand):
    help = ("Turns off an admin's two-step sign-in (lost phone, no recovery codes). "
            "Their admin sessions end; they set it up again at their next sign-in.")

    def add_arguments(self, parser):
        parser.add_argument('email')

    def handle(self, *args, **options):
        user = find_user(options['email'])
        if user is None:
            raise CommandError('No account uses that email address.')
        deleted, _ = TwoFactor.objects.filter(user=user).delete()
        self.stdout.write(f'Two-step sign-in reset for {user.email}.' if deleted else 'It was not turned on for that account.')
