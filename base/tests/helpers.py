import logging
import re
from unittest import mock

from django.contrib.auth.models import User
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from base import two_factor
from base.models import Product, TwoFactor

logging.getLogger('django.request').setLevel(logging.ERROR)  # expected 4xx answers are not news

PASSWORD = 'Corr3ct-Horse!'
COOKIE = '__Secure-proshop_refresh'
ADMIN_SECRET = 'JBSWY3DPEHPK3PXP'  # every test admin's authenticator


@override_settings(
    SITE_URL='https://shop.test',
    # Cheap hashing keeps the suite quick; the real hasher has its own test.
    PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'],
    REFRESH_COOKIE={'name': COOKIE, 'path': '/api/users/', 'secure': True},
    STRIPE_SECRET_KEY='sk_test_x', STRIPE_WEBHOOK_SECRET='whsec_x',
    STORAGES={'default': {'BACKEND': 'django.core.files.storage.InMemoryStorage', 'OPTIONS': {'base_url': '/images/'}},
              'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'}},
)
class ApiTest(APITestCase):
    def setUp(self):
        cache.clear()  # throttles and lockouts live here
        patcher = mock.patch('base.emails.send_later', side_effect=lambda build, *args: build(*args))
        patcher.start()
        self.addCleanup(patcher.stop)

    # --- people ---
    def make_user(self, email='buyer@shop.test', **extra):
        return User.objects.create_user(username=email, email=email, password=PASSWORD, first_name='Buyer', **extra)

    def make_admin(self, email='admin@shop.test', two_factor_on=True):
        user = self.make_user(email, is_staff=True)
        if two_factor_on:
            TwoFactor.objects.create(user=user, secret=ADMIN_SECRET, confirmed=True)
        return user

    def as_user(self, user, verified=True):
        """A client signed in as this user. An admin's session has passed two-step sign-in unless verified=False."""
        refresh = RefreshToken.for_user(user)
        record = two_factor.enrolled(user)
        if record and verified:
            refresh[two_factor.CLAIM] = two_factor.fingerprint(record)
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {refresh.access_token}')
        return client

    def login(self, email='buyer@shop.test', password=PASSWORD, client=None, **headers):
        return (client or self.client).post(
            '/api/users/login/', {'username': email, 'password': password}, headers=headers)

    # --- things ---
    def make_product(self, name='Widget', **extra):
        extra = {'brand': 'Acme', 'category': 'Audio', 'price': '20.00', 'countInStock': 5, **extra}
        return Product.objects.create(name=name, **extra)

    # --- email ---
    def last_link(self, index=-1):
        """(path, token) of the link in a sent email."""
        found = re.search(r'https://shop\.test(/[\w-]+)(?:#(\S+))?', mail.outbox[index].body)
        return found.group(1), found.group(2)

    def assertError(self, response, status, text=''):
        self.assertEqual(response.status_code, status, response.content[:300])
        self.assertIsInstance(response.json()['detail'], str)
        self.assertIn(text, response.json()['detail'])
