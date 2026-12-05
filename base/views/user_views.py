from django.contrib.auth import authenticate
from django.contrib.auth.hashers import make_password
from django.contrib.auth.models import User
from django.contrib.auth.models import update_last_login
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import generics
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied, Throttled, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from base import emails
from base.auth import (
    clear_failures, drop_session_cookie, end_session, find_user, is_cross_site, is_locked_out, is_pending,
    read_link_token, read_refresh_cookie, start_session,
)
from base.models import PendingActivation
from base.serializers import (
    AdminUserSerializer, EmailOnlySerializer, LinkSerializer, LoginSerializer, NewPasswordSerializer,
    ProfileSerializer, RegisterSerializer, UserSerializer, check_password_strength,
)
from base.throttling import limit_emails
from base.two_factor import CLAIM, IsAdmin, enrolled, make_ticket

BAD_LINK = 'This link is invalid or has expired. Please request a new one.'


class PublicView(APIView):
    """Open to visitors. Ignores any token, so a stale one can't block signing in."""
    authentication_classes = []
    permission_classes = [AllowAny]

    def get_authenticate_header(self, request):
        return 'Bearer'  # lets a failed sign-in answer 401 instead of 403

    def read(self, serializer_class):
        serializer = serializer_class(data=self.request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data


# --- Signing in and out ------------------------------------------------------

class LoginView(PublicView):
    throttle_scope = 'login'

    def post(self, request):
        data = self.read(LoginSerializer)
        email = data['username']
        if is_locked_out(email):
            raise Throttled(detail='locked', wait=900)
        user = authenticate(request, username=email, password=data['password'])
        if user is None:
            inactive = getattr(request, 'inactive_user', None)
            if inactive and is_pending(inactive):
                raise PermissionDenied(
                    'Please activate your account first. Open the link we emailed you, then sign in.',
                    code='inactive')
            raise AuthenticationFailed('Invalid email or password.')
        if user.is_staff and enrolled(user):
            # Half-way: the authenticator code comes next (two_factor_views.LoginCodeView).
            return Response({'twoFactor': True, 'ticket': make_ticket(user)})
        update_last_login(None, user)
        return start_session(user, UserSerializer(user).data)


class RefreshView(PublicView):
    """Trades the HttpOnly session cookie for a short-lived access token."""
    throttle_scope = 'refresh'

    def post(self, request):
        if is_cross_site(request):
            raise PermissionDenied
        user, token = read_refresh_cookie(request)
        if user is None:
            return drop_session_cookie(Response({'detail': 'Please sign in again.'}, status=401))
        return Response({**UserSerializer(user).data, 'token': str(token.access_token)})


class LogoutView(PublicView):
    def post(self, request):
        if is_cross_site(request):
            raise PermissionDenied
        end_session(request)
        return drop_session_cookie(Response(status=204))


# --- Creating and activating an account ----------------------------------------

class RegisterView(PublicView):
    """Creates an inactive account and emails its activation link.

    The answer is the same whether or not the address is already taken, so this
    form can't be used to find out who has an account.
    """
    throttle_scope = 'register'

    def post(self, request):
        data = self.read(RegisterSerializer)
        limit_emails(request, self, data['email'])
        email, password = data['email'], make_password(data['password'])
        try:
            with transaction.atomic():
                user = find_user(email)
                if user and not is_pending(user):
                    emails.send_now(emails.already_registered, user.email)
                else:
                    # Signing up again replaces an unconfirmed attempt, and the new
                    # password silently kills any link sent for the old one.
                    user = user or User(email=email)
                    user.first_name, user.password, user.is_active = data['name'], password, False
                    user.save()
                    PendingActivation.objects.get_or_create(user=user)
                    # Inside the transaction: if the email can't be sent, nothing is kept.
                    emails.send_now(emails.activation, user)
        except IntegrityError:
            pass  # the same address was submitted twice at once; the first one won
        return Response({'detail': f'Almost there! We sent an activation link to {email}.'}, status=201)


class ActivateView(PublicView):
    """Opens the link from an activation email or a change-of-address email."""
    throttle_scope = 'link'

    def post(self, request):
        token = self.read(LinkSerializer)['token']
        with transaction.atomic():
            locked = User.objects.select_for_update()
            user, _ = read_link_token(token, 'activate', locked)
            if user:
                if is_pending(user):
                    user.is_active = True
                    user.save(update_fields=['is_active'])
                    user.pending_activation.delete()
                if user.is_active:
                    return Response({'detail': 'Your account is active. You can sign in now.'})
            user, new_email = read_link_token(token, 'email', locked)
            if user and user.is_active and not find_user(new_email):
                user.email = new_email
                user.save(update_fields=['email', 'username'])
                return Response({'detail': 'Your new email address is confirmed. Use it to sign in.'})
        raise ValidationError(BAD_LINK)


class ResendActivationView(PublicView):
    throttle_scope = 'link'

    def post(self, request):
        email = self.read(EmailOnlySerializer)['email']
        limit_emails(request, self, email)
        user = find_user(email)
        if user and is_pending(user):
            emails.send_later(emails.activation, user)
        return Response({'detail': 'If this account is waiting for activation, a new link is on its way.'})


# --- Forgotten password --------------------------------------------------------

class ForgotPasswordView(PublicView):
    throttle_scope = 'link'

    def post(self, request):
        email = self.read(EmailOnlySerializer)['email']
        limit_emails(request, self, email)
        user = find_user(email)
        if user and user.is_active:
            emails.send_later(emails.password_reset, user)
        elif user and is_pending(user):
            emails.send_later(emails.activation, user)
        return Response({'detail': 'If an account uses this email, a reset link is on its way.'})


class CheckResetLinkView(PublicView):
    """Lets the page say a link has expired before the customer types a new password."""
    throttle_scope = 'link'

    def post(self, request):
        user, _ = read_link_token(self.read(LinkSerializer)['token'], 'reset')
        if user is None or not user.is_active:
            raise ValidationError(BAD_LINK)
        return Response({'detail': 'ok'})


class ResetPasswordView(PublicView):
    throttle_scope = 'link'

    def post(self, request):
        data = self.read(NewPasswordSerializer)
        with transaction.atomic():
            user, _ = read_link_token(data['token'], 'reset', User.objects.select_for_update())
            if user is None or not user.is_active:
                raise ValidationError(BAD_LINK)
            check_password_strength(
                data['password'], username=user.username, email=user.email, first_name=user.first_name)
            user.set_password(data['password'])
            user.save(update_fields=['password'])
        clear_failures(user.email)
        emails.send_later(emails.password_changed, user)
        return Response({'detail': 'Your password has been changed. You can sign in now.'})


# --- Own profile ---------------------------------------------------------------

class ProfileView(APIView):
    def get(self, request):
        return Response(UserSerializer(request.user).data)


class ProfileUpdateView(APIView):
    throttle_scope = 'profile'

    def put(self, request):
        serializer = ProfileSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        data, user = serializer.validated_data, request.user

        # A new address only takes effect once its owner opens the emailed link.
        # A taken address gets no email, and the answer doesn't reveal that.
        pending_email = data['email'] if data['changing_email'] else None
        if pending_email:
            limit_emails(request, self, pending_email)

        user.first_name = data['name']
        if data['password']:
            user.set_password(data['password'])
        user.save(update_fields=['first_name', 'password'])
        if pending_email and not find_user(pending_email):
            emails.send_now(emails.confirm_new_email, user, pending_email)
        if data['password']:
            emails.send_later(emails.password_changed, user)
        # A new password ends every session, so this device gets a fresh one.
        mfa = request.auth.get(CLAIM) if request.auth is not None else None  # an admin stays verified
        return start_session(user, {**UserSerializer(user).data, 'pendingEmail': pending_email}, mfa=mfa)


# --- Admin dashboard -------------------------------------------------------------

class UserListView(generics.ListAPIView):
    permission_classes = [IsAdmin]
    serializer_class = UserSerializer
    queryset = User.objects.order_by('id')


class UserDetailView(generics.RetrieveAPIView):
    permission_classes = [IsAdmin]
    serializer_class = UserSerializer
    queryset = User.objects.all()


class UserUpdateView(APIView):
    permission_classes = [IsAdmin]

    def put(self, request, pk):
        user = get_object_or_404(User, pk=pk)
        serializer = AdminUserSerializer(user, data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if user == request.user and not data['isAdmin']:
            raise ValidationError('You cannot remove your own admin access.')
        if user.is_superuser and not request.user.is_superuser:
            raise ValidationError('Only a superuser can change this account.')

        user.first_name = data['name']
        user.email = data['email']
        user.is_staff = data['isAdmin']
        if not data['isAdmin']:
            user.is_superuser = False
        try:
            with transaction.atomic():
                user.save()
        except IntegrityError as exc:
            raise ValidationError('Another account already uses this email.') from exc
        return Response(UserSerializer(user).data)


class UserDeleteView(APIView):
    permission_classes = [IsAdmin]

    def delete(self, request, pk):
        user = get_object_or_404(User, pk=pk)
        if user == request.user or (user.is_superuser and not request.user.is_superuser):
            raise ValidationError('You cannot delete this account.')
        user.delete()
        return Response('User was deleted')
