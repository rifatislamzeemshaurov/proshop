"""Everything about proving who someone is: passwords, sessions and emailed links."""
import hashlib

from asgiref.sync import sync_to_async
from django.conf import settings
from django.contrib.auth.backends import ModelBackend
from django.contrib.auth.hashers import Argon2PasswordHasher, make_password
from django.contrib.auth.models import User
from django.core import signing
from django.core.cache import cache
from django.core.exceptions import PermissionDenied
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.response import Response
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import datetime_from_epoch

from .models import PendingActivation, RevokedToken


# --- Passwords ---------------------------------------------------------------

class PasswordHasher(Argon2PasswordHasher):
    """Argon2id at OWASP's recommended cost (19 MiB, 2 passes, 1 lane)."""
    time_cost = 2
    memory_cost = 19456
    parallelism = 1


def _failures_key(email):
    return 'login-failures-' + hashlib.sha256(email.strip().lower().encode()).hexdigest()


def is_locked_out(email):
    return cache.get(_failures_key(email), 0) >= settings.LOGIN_MAX_FAILURES


def clear_failures(email):
    cache.delete(_failures_key(email))


def count_failure(email):
    key = _failures_key(email)
    cache.set(key, cache.get(key, 0) + 1, settings.LOGIN_LOCKOUT_SECONDS)


def find_user(email):
    return User.objects.filter(username__iexact=email.strip()).order_by('pk').first()


class EmailBackend(ModelBackend):
    """Email + password, with a pause after repeated failures.

    Used by both the storefront API and Django's admin login.
    """

    def authenticate(self, request, username=None, password=None, **kwargs):
        if not username or not password:
            return None
        if is_locked_out(username):
            raise PermissionDenied
        user = find_user(username)
        if user is None:
            make_password(password)  # same work as a real check, so timing reveals nothing
        elif user.check_password(password):
            clear_failures(username)
            if user.is_active:
                return user
            # Right password, but not usable yet: let the login view explain why.
            if request is not None:
                request.inactive_user = user
            return None
        count_failure(username)
        return None

    aauthenticate = sync_to_async(authenticate, thread_sensitive=True)


# --- Sessions ----------------------------------------------------------------

def is_cross_site(request):
    """True when a browser says another site triggered this request.

    Guards the two endpoints that rely on a cookie. Browsers set this header
    themselves and scripts cannot change it.
    """
    return request.headers.get('Sec-Fetch-Site', 'same-origin') != 'same-origin'


def start_session(user, data, status=200, mfa=None):
    """Sign the user in: access token in the body, refresh token in a cookie.

    mfa: proof that an admin also passed two-step sign-in (base/two_factor.py). It is
    copied into every access token this session hands out.
    """
    refresh = RefreshToken.for_user(user)
    if mfa:
        refresh['mfa'] = mfa
    response = Response({**data, 'token': str(refresh.access_token)}, status=status)
    response.set_cookie(
        settings.REFRESH_COOKIE['name'], str(refresh),
        max_age=int(settings.SIMPLE_JWT['REFRESH_TOKEN_LIFETIME'].total_seconds()),
        path=settings.REFRESH_COOKIE['path'], secure=settings.REFRESH_COOKIE['secure'],
        httponly=True, samesite='Strict',
    )
    return response


def drop_session_cookie(response):
    response.delete_cookie(
        settings.REFRESH_COOKIE['name'], path=settings.REFRESH_COOKIE['path'], samesite='Strict')
    return response


def read_refresh_cookie(request):
    """(user, token) for a valid session cookie, otherwise (None, None)."""
    try:
        token = RefreshToken(request.COOKIES.get(settings.REFRESH_COOKIE['name'], ''))
        # Also rejects disabled accounts and sessions older than the last password change.
        user = JWTAuthentication().get_user(token)
    except (TokenError, AuthenticationFailed):
        return None, None
    if RevokedToken.objects.filter(jti=token['jti']).exists():
        return None, None
    return user, token


def end_session(request):
    user, token = read_refresh_cookie(request)
    if token is not None:
        now = timezone.now()
        RevokedToken.objects.filter(expiresAt__lt=now).delete()
        RevokedToken.objects.get_or_create(
            jti=token['jti'], defaults={'expiresAt': datetime_from_epoch(token['exp'])})


# --- Emailed links -----------------------------------------------------------
# A link carries a signed, expiring token. The fingerprint ties it to the
# account's current state, so it stops working as soon as it has been used.

def _fingerprint(user, purpose, extra):
    state = [user.pk, user.password, user.email, extra]
    if purpose == 'reset':
        state.append(user.last_login)  # signing in cancels an unused reset link
    return salted_hmac(f'proshop.link.{purpose}', repr(state), algorithm='sha256').hexdigest()[:40]


def make_link_token(user, purpose, extra=''):
    return signing.dumps([user.pk, _fingerprint(user, purpose, extra), extra], salt=f'proshop.link.{purpose}')


def read_link_token(token, purpose, users=None):
    """(user, extra) for a genuine, unexpired, unused link, otherwise (None, '')."""
    try:
        pk, fingerprint, extra = signing.loads(
            token, salt=f'proshop.link.{purpose}', max_age=settings.EMAIL_LINK_MAX_AGE[purpose])
    except (signing.BadSignature, ValueError, TypeError):
        return None, ''
    user = (users or User.objects).filter(pk=pk).first()
    if user is None or not constant_time_compare(fingerprint, _fingerprint(user, purpose, extra)):
        return None, ''
    return user, extra


def is_pending(user):
    return not user.is_active and PendingActivation.objects.filter(user=user).exists()
