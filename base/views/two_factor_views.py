"""Two-step sign-in for admins: finishing a sign-in, turning it on, new recovery codes."""
from django.conf import settings
from django.contrib.auth.models import update_last_login
from django.db import transaction
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, AuthenticationFailed, PermissionDenied, Throttled
from rest_framework.response import Response
from rest_framework.views import APIView

from base import emails
from base.auth import count_failure, is_locked_out, start_session
from base.models import TwoFactor
from base.serializers import UserSerializer
from base.two_factor import (
    IsAdmin, check_code, codes_locked, count_wrong_code, enrolled, fingerprint, matching_step, new_recovery_codes,
    new_secret, qr_code, read_ticket, setup_uri,
)
from base.views.user_views import PublicView

WRONG_CODE = 'That code is not right. Check the time on your phone, or use a recovery code.'


class Refused(APIException):
    """A 400 whose code reaches the browser, which uses it to choose what to show."""
    status_code = status.HTTP_400_BAD_REQUEST


class CodeSerializer(serializers.Serializer):
    ticket = serializers.CharField(max_length=500)
    code = serializers.CharField(max_length=20, trim_whitespace=True)


class EnableSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=20, trim_whitespace=True)
    password = serializers.CharField(max_length=128, trim_whitespace=False)


class PasswordSerializer(serializers.Serializer):
    password = serializers.CharField(max_length=128, trim_whitespace=False)


class LoginCodeView(PublicView):
    """Second step of an admin's sign-in: the code from their authenticator app."""
    throttle_scope = 'login'

    def post(self, request):
        data = self.read(CodeSerializer)
        user = read_ticket(data['ticket'])
        if user is None:
            raise AuthenticationFailed('Your sign-in took too long. Please enter your password again.', code='ticket_expired')
        if codes_locked(user):
            raise Throttled(detail='locked', wait=settings.LOGIN_LOCKOUT_SECONDS)
        record = enrolled(user)
        if record is None or not check_code(user, record, data['code']):
            raise AuthenticationFailed(WRONG_CODE, code='wrong_code')
        update_last_login(None, user)
        record.refresh_from_db()
        body = {**UserSerializer(user).data, 'recoveryCodesLeft': len(record.recoveryCodes)}
        return start_session(user, body, mfa=fingerprint(record))


class AdminSelfView(APIView):
    """Only for admins acting on their own account."""

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if not request.user.is_staff:
            raise PermissionDenied

    def read(self, serializer_class):
        serializer = serializer_class(data=self.request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data

    def confirm_password(self, password):
        user = self.request.user
        if is_locked_out(user.username):
            raise Throttled(detail='locked', wait=settings.LOGIN_LOCKOUT_SECONDS)
        if not user.check_password(password):
            count_failure(user.username)
            raise Refused('That password is not right.', code='wrong_password')


class SetupView(AdminSelfView):
    """Step one of turning it on: a new secret for the authenticator app to scan."""
    throttle_scope = 'profile'

    def post(self, request):
        user = request.user
        if enrolled(user):
            raise Refused(
                'Two-step sign-in is already on for this account. Sign out, then sign in again with your '
                'authenticator code.', code='two_factor_on')
        secret = new_secret()
        TwoFactor.objects.update_or_create(
            user=user, defaults={'secret': secret, 'confirmed': False, 'lastStep': 0, 'recoveryCodes': []})
        uri = setup_uri(secret, user.email)
        return Response({'secret': secret, 'uri': uri, 'qr': qr_code(uri)})


class EnableView(AdminSelfView):
    """Step two: the admin proves the app works, and that it's really them, to switch it on."""
    throttle_scope = 'login'

    def post(self, request):
        data = self.read(EnableSerializer)
        user = request.user
        self.confirm_password(data['password'])
        if codes_locked(user):
            raise Throttled(detail='locked', wait=settings.LOGIN_LOCKOUT_SECONDS)
        codes, hashes = new_recovery_codes()
        with transaction.atomic():
            record = TwoFactor.objects.select_for_update().filter(user=user, confirmed=False).first()
            step = record and matching_step(record.secret, data['code'].replace(' ', ''))
            if step:
                record.confirmed, record.lastStep, record.recoveryCodes = True, step, hashes
                record.save()
        if record is None:
            raise Refused('Start the setup again: scan a new QR code.', code='no_setup')
        if not step:
            count_wrong_code(user)  # outside the transaction, so the count is kept
            raise Refused(WRONG_CODE, code='wrong_code')
        emails.send_later(emails.two_factor_on, user)
        return start_session(user, {**UserSerializer(user).data, 'recoveryCodes': codes}, mfa=fingerprint(record))


class RecoveryCodesView(AdminSelfView):
    """A fresh set of ten recovery codes. The old ones stop working."""
    permission_classes = [IsAdmin]
    throttle_scope = 'profile'

    def post(self, request):
        self.confirm_password(self.read(PasswordSerializer)['password'])
        codes, hashes = new_recovery_codes()
        TwoFactor.objects.filter(user=request.user, confirmed=True).update(recoveryCodes=hashes)
        return Response({'recoveryCodes': codes})
