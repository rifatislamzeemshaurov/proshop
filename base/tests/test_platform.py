import os
import subprocess
import sys
from email import message_from_bytes
from unittest import mock

from botocore.stub import ANY, Stubber
from django.conf import settings
from django.contrib.auth.models import User
from django.core import mail
from django.core.management import call_command
from django.test import SimpleTestCase, override_settings
from django.urls import get_resolver

from base import mail_backend
from base.models import Product, Review

from .helpers import PASSWORD, ApiTest


class Platform(ApiTest):
    def test_health_check_works_for_any_host(self):
        self.assertEqual(self.client.get('/healthz', headers={'host': '10.0.3.17:8000'}).status_code, 200)

    def test_other_hosts_are_refused(self):
        self.assertEqual(self.client.get('/api/products/', headers={'host': 'evil.example'}).status_code, 400)

    def test_json_not_found(self):
        for path in ('/api/nope/', '/api/products/update/abc/'):
            r = self.client.get(path)
            self.assertEqual((r.status_code, r['Content-Type']), (404, 'application/json'))

    def test_crashes_do_not_leak_details(self):
        self.client.raise_request_exception = False
        with mock.patch('base.views.product_views.AllProductsView.get', side_effect=RuntimeError('db password is hunter2')), \
                self.assertLogs('django.request', 'ERROR'):
            r = self.client.get('/api/products/all/')
        self.assertEqual(r.status_code, 500)
        self.assertNotIn('hunter2', r.content.decode())
        self.assertIn('detail', r.json())

    def test_security_headers(self):
        r = self.client.get('/api/products/')
        self.assertEqual(r['X-Content-Type-Options'], 'nosniff')
        self.assertEqual(r['X-Frame-Options'], 'DENY')
        self.assertIn("default-src 'none'", r['Content-Security-Policy'])
        self.assertEqual(r['Referrer-Policy'], 'same-origin')

    def test_no_browsable_api_and_no_options_disclosure(self):
        r = self.client.get('/api/products/', headers={'accept': 'text/html'})
        self.assertIn('application/json', r['Content-Type'])
        self.assertEqual(self.client.options('/api/products/').status_code, 405)

    def test_default_admin_address_is_not_django(self):
        self.assertEqual(self.client.get('/admin/').status_code, 404)
        self.assertEqual(self.client.get('/django-admin/login/').status_code, 200)

    def test_django_admin_works(self):
        User.objects.create_superuser('boss@shop.test', 'boss@shop.test', PASSWORD)
        product = self.make_product()
        Review.objects.create(product=product, rating=5)
        self.assertTrue(self.client.login(username='boss@shop.test', password=PASSWORD))
        for model in ('product', 'review', 'saveditem', 'order', 'orderitem', 'shippingaddress'):
            self.assertEqual(self.client.get(f'/django-admin/base/{model}/').status_code, 200, model)
            self.assertEqual(self.client.get(f'/django-admin/base/{model}/add/').status_code, 200, model)

    def test_every_endpoint_is_closed_unless_listed_here(self):
        """A new view must be made public on purpose. (Refresh answers 401: there is no cookie here.)"""
        public = {
            'token_obtain_pair', 'login-code', 'logout', 'register', 'activate', 'activate-resend',
            'password-forgot', 'password-check', 'password-reset', 'stripe-webhook',
            'products', 'products-all', 'top-products', 'product-categories', 'product',
            'product-reviews',  # reading them; posting one needs an account
        }
        found = set()
        for prefix in get_resolver().url_patterns:
            if not str(prefix.pattern).startswith('api/'):
                continue
            for route in prefix.url_patterns:
                url = '/' + str(prefix.pattern) + str(route.pattern).replace('<int:pk>', '1')
                for method in ('get', 'post', 'put', 'delete'):
                    status = getattr(self.client, method)(url).status_code
                    if status not in (401, 405):
                        found.add(route.name)
        self.assertEqual(found, public)

    def test_bootstrap_fills_an_empty_store_once(self):
        with override_settings(FIRST_ADMIN_EMAIL='Boss@Shop.test', FIRST_ADMIN_PASSWORD=PASSWORD):
            call_command('bootstrap', verbosity=0)
            self.assertEqual((Product.objects.count(), Review.objects.count()), (13, 41))
            Product.objects.filter(pk=1).delete()
            call_command('bootstrap', verbosity=0)
        self.assertEqual(Product.objects.count(), 12)
        self.assertEqual(User.objects.get(is_superuser=True).email, 'boss@shop.test')
        self.assertEqual(self.login('boss@shop.test').json()['isAdmin'], True)
        p = Product.objects.get(pk=27)
        self.assertEqual(p.numReviews, p.review_set.count())
        self.make_product()  # ids continue after the seeded ones

    def test_bootstrap_never_promotes_a_customer(self):
        customer = self.make_user('boss@shop.test')
        with override_settings(FIRST_ADMIN_EMAIL='boss@shop.test', FIRST_ADMIN_PASSWORD='x'):
            call_command('bootstrap', verbosity=0, stderr=mock.Mock())
        customer.refresh_from_db()
        self.assertFalse(customer.is_superuser or customer.is_staff)


class SES(SimpleTestCase):
    @override_settings(MAILERS={'default': {'BACKEND': 'base.mail_backend.SESBackend', 'OPTIONS': {'region': 'ap-south-1'}}})
    def test_sends_through_ses_without_stored_credentials(self):
        mail_backend._client.cache_clear()
        with mock.patch.dict(os.environ, {'AWS_ACCESS_KEY_ID': 'x', 'AWS_SECRET_ACCESS_KEY': 'x'}):
            client = mail_backend._client('ap-south-1')
        self.addCleanup(mail_backend._client.cache_clear)
        with Stubber(client) as stub:
            stub.add_response('send_email', {'MessageId': '1'}, {
                'FromEmailAddress': 'ProShop <no-reply@shop.test>', 'Destination': {'ToAddresses': ['a@b.test']},
                'Content': {'Raw': {'Data': ANY}}})
            with mock.patch.object(client, 'send_email', wraps=client.send_email) as send:
                message = mail.EmailMultiAlternatives('Hé', 'text', 'ProShop <no-reply@shop.test>', ['a@b.test'])
                message.attach_alternative('<b>html</b>', 'text/html')
                self.assertEqual(message.send(), 1)
        raw = message_from_bytes(send.call_args.kwargs['Content']['Raw']['Data'])
        self.assertEqual(raw['To'], 'a@b.test')
        self.assertEqual([p.get_content_type() for p in raw.walk()], ['multipart/alternative', 'text/plain', 'text/html'])


class ProductionSettings(SimpleTestCase):
    """Runs Django's own deployment audit with the environment ECS will provide."""

    ENV = {
        'DJANGO_DEBUG': 'false', 'DJANGO_SECRET_KEY': 'test-only-Zq8vXw2LrT5yBn7mKj4hGf6dSa9pOi3uYe1cVxCz0', 'SITE_URL': 'https://shop.test',
        'DJANGO_ALLOWED_HOSTS': 'shop.test', 'DB_HOST': 'db', 'DB_PASSWORD': 'x', 'MEDIA_BUCKET': 'b',
        'AWS_REGION': 'ap-south-1', 'EMAIL_PROVIDER': 'ses', 'EMAIL_FROM': 'ProShop <no-reply@shop.test>', 'TRUSTED_PROXIES': '2',
    }

    def run_django(self, *args, **changes):
        return subprocess.run([sys.executable, *args], cwd=settings.BASE_DIR, capture_output=True, text=True,
                              env={**os.environ, **self.ENV, **changes}, timeout=120)

    def test_deployment_audit_is_clean(self):
        r = self.run_django('manage.py', 'check', '--deploy', '--fail-level', 'WARNING')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_refuses_to_start_without_a_strong_key(self):
        r = self.run_django('manage.py', 'check', DJANGO_SECRET_KEY='short')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('DJANGO_SECRET_KEY', r.stderr)

    def test_effective_values(self):
        r = self.run_django('-c', (
            "import os; os.environ['DJANGO_SETTINGS_MODULE']='backend.settings'\n"
            "from django.conf import settings as s\n"
            "print(s.DEBUG, s.SESSION_COOKIE_SECURE, s.CSRF_COOKIE_SECURE, s.REFRESH_COOKIE['secure'], s.REFRESH_COOKIE['name'],\n"
            "      s.STORAGES['default']['BACKEND'], s.MAILERS['default']['BACKEND'], s.CACHES['default']['BACKEND'],\n"
            "      s.DATABASES['default']['ENGINE'], s.REST_FRAMEWORK['NUM_PROXIES'], s.ALLOWED_HOSTS)"))
        self.assertEqual(r.stdout.split(), [
            'False', 'True', 'True', 'True', '__Secure-proshop_refresh', 'base.storage.MediaStorage',
            'base.mail_backend.SESBackend', 'django.core.cache.backends.db.DatabaseCache',
            'django.db.backends.postgresql', '2', "['shop.test']"], r.stderr)
