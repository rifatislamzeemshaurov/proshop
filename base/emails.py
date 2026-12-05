"""The emails ProShop sends. Links carry their token after '#', so it never reaches
a server log, a proxy or a Referer header."""
import logging
from concurrent.futures import ThreadPoolExecutor

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string
from rest_framework.exceptions import APIException

from .auth import make_link_token

logger = logging.getLogger(__name__)
_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix='mail')


class DeliveryFailed(APIException):
    status_code = 503
    default_detail = "We couldn't send the email right now. Please try again in a few minutes."
    default_code = 'email_failed'


def _send(to, subject, **context):
    context = {'subject': subject, 'site': settings.SITE_URL, **context}
    message = EmailMultiAlternatives(subject, render_to_string('emails/message.txt', context), to=[to])
    message.attach_alternative(render_to_string('emails/message.html', context), 'text/html')
    message.send()


def send_now(build, *args):
    """Send before answering. Raises DeliveryFailed so the caller can undo its work."""
    try:
        build(*args)
    except Exception as exc:
        logger.exception('Email could not be sent')
        raise DeliveryFailed from exc


def send_later(build, *args):
    """Send after answering, so the response time never reveals whether an account exists."""
    def run():
        try:
            build(*args)
        except Exception:
            logger.exception('Email could not be sent')
    _pool.submit(run)


def activation(user):
    _send(
        user.email, 'Activate your ProShop account',
        heading='Welcome to ProShop',
        text='Confirm this email address to activate your account.',
        button='Activate my account',
        link=f'{settings.SITE_URL}/activate#{make_link_token(user, "activate")}',
        note='This link works for 24 hours. If you did not create an account, you can ignore this email.',
    )


def already_registered(email):
    _send(
        email, 'You already have a ProShop account',
        heading='You already have an account',
        text='Someone, hopefully you, tried to create a ProShop account with this email address. '
             'You can sign in with your existing password, or reset it if you have forgotten it.',
        button='Sign in',
        link=f'{settings.SITE_URL}/login',
        note='If this was not you, no action is needed. Nothing has changed on your account.',
    )


def confirm_new_email(user, new_email):
    _send(
        new_email, 'Confirm your new email address',
        heading='Confirm your new email',
        text='Confirm this address to use it for signing in to your ProShop account.',
        button='Confirm email address',
        link=f'{settings.SITE_URL}/activate#{make_link_token(user, "email", new_email)}',
        note='This link works for 24 hours. If you did not ask for this, you can ignore this email.',
    )


def password_reset(user):
    _send(
        user.email, 'Reset your ProShop password',
        heading='Reset your password',
        text='We received a request to reset your password. Choose a new one with the button below.',
        button='Choose a new password',
        link=f'{settings.SITE_URL}/reset-password#{make_link_token(user, "reset")}',
        note='This link works once, for 30 minutes. If you did not ask for it, you can ignore this email: '
             'your password stays the same.',
    )


def two_factor_on(user):
    _send(
        user.email, 'Two-step sign-in is on for your ProShop admin account',
        heading='Two-step sign-in is on',
        text='Signing in to your ProShop admin account now also needs a code from your authenticator app. '
             'Keep your recovery codes somewhere safe: each one lets you in once if you lose your phone.',
        button='Open the admin dashboard',
        link=f'{settings.SITE_URL}/admin',
        note='If this was not you, someone knows your password: reset it right away, and ask another admin to '
             'reset your two-step sign-in.',
    )


def password_changed(user):
    _send(
        user.email, 'Your ProShop password was changed',
        heading='Your password was changed',
        text='The password of your ProShop account was just changed, and every device has been signed out.',
        button='Sign in',
        link=f'{settings.SITE_URL}/login',
        note='If this was not you, reset your password right away from the sign-in page.',
    )
