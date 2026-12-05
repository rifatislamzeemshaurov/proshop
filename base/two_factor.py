"""Two-step sign-in for admin accounts: a code from an authenticator app (TOTP, RFC 6238).

An admin signs in with their password, then with the 6-digit code their phone shows,
or one of ten single-use recovery codes. A session that passed this step carries a
fingerprint of the admin's current authenticator; admin access checks it on every
request, so resetting someone's authenticator cancels their admin sessions at once.
"""
import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

from django.conf import settings
from django.contrib.auth.models import User
from django.core import signing
from django.core.cache import cache
from django.db import transaction
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import BasePermission

from .models import TwoFactor

ISSUER = 'ProShop'
STEP = 30          # seconds each code lasts
DIGITS = 6
DRIFT = 1          # also accept the code just before and after, for a phone clock that is slightly off
RECOVERY_CODES = 10
CLAIM = 'mfa'      # the session's proof that it passed this step


# --- Codes -------------------------------------------------------------------

def new_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip('=')


def code_at(secret, step):
    key = base64.b32decode(secret + '=' * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack('>Q', step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack('>I', digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10 ** DIGITS).zfill(DIGITS)


def matching_step(secret, code, now=None):
    """The time step whose code this is, or None."""
    current = int((time.time() if now is None else now) // STEP)
    found = None
    for step in range(current - DRIFT, current + DRIFT + 1):
        if constant_time_compare(code_at(secret, step), code):
            found = step  # keep looping: same work whichever step matches
    return found


def setup_uri(secret, email):
    label = quote(f'{ISSUER}:{email}')
    return f'otpauth://totp/{label}?secret={secret}&issuer={ISSUER}&algorithm=SHA1&digits={DIGITS}&period={STEP}'


def qr_code(uri):
    """The setup address as a QR code image, ready for an <img src>."""
    import segno  # only needed while setting up
    return segno.make(uri, error='m').svg_data_uri(scale=5, border=2, dark='#000', light='#fff')


# --- Recovery codes ------------------------------------------------------------

def _hash_recovery(code):
    return salted_hmac('proshop.2fa.recovery', code, algorithm='sha256').hexdigest()


def _normalise(code):
    return ''.join(c for c in code.lower() if c.isalnum())


def new_recovery_codes():
    """(codes to show once, hashes to store)."""
    codes = [secrets.token_hex(5) for _ in range(RECOVERY_CODES)]
    return [f'{c[:5]}-{c[5:]}' for c in codes], [_hash_recovery(c) for c in codes]


# --- Checking a code ---------------------------------------------------------

def enrolled(user):
    """The admin's confirmed authenticator, or None."""
    return TwoFactor.objects.filter(user=user, confirmed=True).first()


def _check(record, code):
    """True for a fresh authenticator code or an unused recovery code. Uses either up."""
    code = code.strip().replace(' ', '')
    if code.isdigit() and len(code) == DIGITS:
        with transaction.atomic():
            record = TwoFactor.objects.select_for_update().get(pk=record.pk)
            step = matching_step(record.secret, code)
            if step is None or step <= record.lastStep:  # a code works once, even within its 30 seconds
                return False
            record.lastStep = step
            record.save(update_fields=['lastStep'])
            return True
    hashed = _hash_recovery(_normalise(code))
    with transaction.atomic():
        record = TwoFactor.objects.select_for_update().get(pk=record.pk)
        remaining = [h for h in record.recoveryCodes if not constant_time_compare(h, hashed)]
        if len(remaining) == len(record.recoveryCodes):
            return False
        record.recoveryCodes = remaining
        record.save(update_fields=['recoveryCodes'])
        return True


# Wrong codes have their own count: typing the right password must not reset it, or
# someone who knows the password could keep guessing codes forever.

def _failures_key(user):
    return f'two-factor-failures-{user.pk}'


def codes_locked(user):
    return cache.get(_failures_key(user), 0) >= settings.LOGIN_MAX_FAILURES


def count_wrong_code(user):
    key = _failures_key(user)
    cache.set(key, cache.get(key, 0) + 1, settings.LOGIN_LOCKOUT_SECONDS)


def check_code(user, record, code):
    """Like _check, with at most LOGIN_MAX_FAILURES wrong codes per lockout period."""
    if codes_locked(user):
        return False
    if _check(record, code or ''):
        cache.delete(_failures_key(user))
        return True
    count_wrong_code(user)
    return False


# --- Sign-in tickets ----------------------------------------------------------
# Between the password and the code, the browser holds a short-lived signed ticket.

TICKET_SALT = 'proshop.2fa.ticket'
TICKET_MAX_AGE = 5 * 60


def _password_state(user):
    # Changes with the password, so a ticket dies with it. Reveals nothing about the hash.
    return salted_hmac(TICKET_SALT, user.password, algorithm='sha256').hexdigest()[:24]


def make_ticket(user):
    """Proof, for a few minutes, that this person typed the right password."""
    return signing.dumps([user.pk, _password_state(user)], salt=TICKET_SALT)


def read_ticket(ticket):
    try:
        pk, state = signing.loads(ticket, salt=TICKET_SALT, max_age=TICKET_MAX_AGE)
    except (signing.BadSignature, ValueError, TypeError):
        return None
    user = User.objects.filter(pk=pk, is_active=True, is_staff=True).first()
    if user is None or not constant_time_compare(_password_state(user), str(state)):
        return None
    return user


# --- Sessions and admin access -------------------------------------------------

def fingerprint(record):
    """Changes whenever the authenticator does, ending the sessions that used the old one."""
    return salted_hmac('proshop.2fa.session', f'{record.user_id}:{record.secret}', algorithm='sha256').hexdigest()[:24]


def is_verified_admin(request):
    """An admin whose session passed the second step with their current authenticator."""
    user = request.user
    if not (user and user.is_authenticated and user.is_staff):
        return False
    claim = request.auth.get(CLAIM) if request.auth is not None and hasattr(request.auth, 'get') else None
    if not claim:
        return False
    record = enrolled(user)
    return record is not None and constant_time_compare(claim, fingerprint(record))


class IsAdmin(BasePermission):
    """Admin access: staff, signed in with both their password and their authenticator."""

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated and user.is_staff):
            return False
        if not is_verified_admin(request):
            raise PermissionDenied(
                'Admin access needs two-step sign-in. Set it up, or sign in again with your authenticator code.',
                code='two_factor_required')
        return True
