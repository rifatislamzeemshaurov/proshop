import time
from io import StringIO
from unittest import mock

from django.core import mail
from django.core.management import call_command
from django.test import override_settings
from django.urls import reverse

from base import two_factor
from base.models import Order, TwoFactor

from .helpers import ADMIN_SECRET, COOKIE, PASSWORD, ApiTest

RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'  # "12345678901234567890", the RFC 6238 test key


def code(offset=0, secret=ADMIN_SECRET):
    return two_factor.code_at(secret, int(time.time() // two_factor.STEP) + offset)


class CodesTest(ApiTest):
    def test_rfc_6238_test_values(self):
        # The RFC's 8-digit SHA-1 answers, cut to the last 6 digits as apps show them.
        for at, expected in [(59, '287082'), (1111111109, '081804'), (1234567890, '005924'), (2000000000, '279037')]:
            self.assertEqual(two_factor.code_at(RFC_SECRET, at // 30), expected)

    def test_a_little_clock_drift_is_allowed(self):
        now = 1_700_000_000
        step = now // 30
        for offset in (-1, 0, 1):
            self.assertEqual(two_factor.matching_step(RFC_SECRET, two_factor.code_at(RFC_SECRET, step + offset), now), step + offset)
        self.assertIsNone(two_factor.matching_step(RFC_SECRET, two_factor.code_at(RFC_SECRET, step + 3), now))

    def test_setup_address_and_qr(self):
        uri = two_factor.setup_uri('ABC', 'a+b@shop.test')
        self.assertTrue(uri.startswith('otpauth://totp/ProShop%3Aa%2Bb%40shop.test?secret=ABC&issuer=ProShop'))
        self.assertTrue(two_factor.qr_code(uri).startswith('data:image/svg+xml'))


class SignInTest(ApiTest):
    def sign_in(self, email='admin@shop.test'):
        response = self.login(email)
        self.assertEqual(response.status_code, 200)
        return response

    def send_code(self, ticket, value):
        return self.client.post('/api/users/login/code/', {'ticket': ticket, 'code': value})

    def test_customers_sign_in_as_before(self):
        self.make_user()
        response = self.login()
        self.assertIn('token', response.json())
        self.assertIn(COOKIE, response.cookies)

    def test_admin_needs_the_code(self):
        self.make_admin()
        first = self.sign_in()
        self.assertEqual(set(first.json()), {'twoFactor', 'ticket'})
        self.assertNotIn(COOKIE, first.cookies)  # not signed in yet

        self.assertError(self.send_code(first.json()['ticket'], '000000' if code() != '000000' else '111111'), 401, 'not right')
        done = self.send_code(first.json()['ticket'], code())
        self.assertEqual(done.status_code, 200)
        self.assertIn(COOKIE, done.cookies)
        self.assertEqual(done.json()['recoveryCodesLeft'], 0)

        admin = self.client_with(done.json()['token'])
        self.assertEqual(admin.get('/api/users/').status_code, 200)
        # The refreshed session keeps the proof.
        refreshed = self.client.post('/api/users/token/refresh/')
        self.assertEqual(self.client_with(refreshed.json()['token']).get('/api/orders/').status_code, 200)

    def client_with(self, token):
        from rest_framework.test import APIClient
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        return client

    def test_a_code_works_once(self):
        self.make_admin()
        value = code()
        self.assertEqual(self.send_code(self.sign_in().json()['ticket'], value).status_code, 200)
        self.assertError(self.send_code(self.sign_in().json()['ticket'], value), 401, 'not right')

    def test_wrong_codes_lock_the_account_even_with_the_right_password(self):
        self.make_admin()
        wrong = next(c for c in ('000000', '111111', '222222') if c not in {code(-1), code(), code(1)})
        for _ in range(2):
            ticket = self.sign_in().json()['ticket']  # typing the password again must not reset the count
            for _ in range(5):
                self.assertEqual(self.send_code(ticket, wrong).status_code, 401)
        self.assertEqual(self.send_code(self.sign_in().json()['ticket'], code()).status_code, 429)

    def test_recovery_codes_work_once(self):
        admin = self.make_admin()
        codes, hashes = two_factor.new_recovery_codes()
        TwoFactor.objects.filter(user=admin).update(recoveryCodes=hashes)
        done = self.send_code(self.sign_in().json()['ticket'], codes[3].upper().replace('-', ' '))
        self.assertEqual(done.status_code, 200)
        self.assertEqual(done.json()['recoveryCodesLeft'], 9)
        self.assertError(self.send_code(self.sign_in().json()['ticket'], codes[3]), 401, 'not right')

    def test_tickets_are_checked(self):
        admin = self.make_admin()
        ticket = self.sign_in().json()['ticket']
        self.assertError(self.send_code(ticket + 'x', code()), 401, 'took too long')
        with mock.patch('django.core.signing.time.time', return_value=time.time() + 301):
            self.assertError(self.send_code(ticket, code()), 401, 'took too long')
        admin.set_password('An0ther-Password!')
        admin.save()
        self.assertError(self.send_code(ticket, code()), 401, 'took too long')

    def test_ticket_reveals_nothing_about_the_password(self):
        admin = self.make_admin()
        import base64
        import json
        ticket = self.sign_in().json()['ticket']
        payload = json.loads(base64.urlsafe_b64decode(ticket.split(':')[0] + '=='))
        self.assertNotIn(admin.password[-24:], json.dumps(payload))


class AdminAccessTest(ApiTest):
    def test_admin_without_two_step_is_asked_to_set_it_up(self):
        admin = self.make_admin(two_factor_on=False)
        response = self.login('admin@shop.test')
        self.assertIn('token', response.json())  # signed in, but not for admin work
        c = self.as_user(admin)
        for path in ('/api/users/', '/api/orders/'):
            r = c.get(path)
            self.assertEqual(r.status_code, 403)
            self.assertEqual(r.json()['code'], 'two_factor_required')
        self.assertEqual(c.post('/api/products/create/', {}).json()['code'], 'two_factor_required')

    def test_session_without_the_second_step_is_refused(self):
        admin = self.make_admin()
        self.assertEqual(self.as_user(admin, verified=False).get('/api/users/').json()['code'], 'two_factor_required')

    def test_unverified_admin_cannot_read_other_peoples_orders(self):
        admin, buyer = self.make_admin(), self.make_user()
        order = Order.objects.create(user=buyer)
        self.assertEqual(self.as_user(admin, verified=False).get(f'/api/orders/{order.pk}/').status_code, 404)
        self.assertEqual(self.as_user(admin).get(f'/api/orders/{order.pk}/').status_code, 200)

    def test_resetting_ends_admin_sessions(self):
        admin = self.make_admin()
        c = self.as_user(admin)
        self.assertEqual(c.get('/api/users/').status_code, 200)
        out = StringIO()
        call_command('reset_two_factor', 'ADMIN@shop.test', stdout=out)
        self.assertIn('reset', out.getvalue())
        self.assertEqual(c.get('/api/users/').status_code, 403)
        # Set up again with a new secret: the old session still doesn't count.
        TwoFactor.objects.create(user=admin, secret='NEWSECRETNEWSECR', confirmed=True)
        self.assertEqual(c.get('/api/users/').status_code, 403)

    def test_customers_get_no_setup(self):
        c = self.as_user(self.make_user())
        self.assertEqual(c.post('/api/users/two-factor/setup/').status_code, 403)


class SetupTest(ApiTest):
    def setUp(self):
        super().setUp()
        self.admin = self.make_admin(two_factor_on=False)
        self.c = self.as_user(self.admin)

    def enable(self, value, password=PASSWORD):
        return self.c.post('/api/users/two-factor/enable/', {'code': value, 'password': password})

    def test_turning_it_on(self):
        setup = self.c.post('/api/users/two-factor/setup/').json()
        self.assertTrue(setup['qr'].startswith('data:image/svg+xml'))
        self.assertIn(setup['secret'], setup['uri'])

        self.assertError(self.enable(code(secret=setup['secret']), 'wrong'), 400, 'password is not right')
        wrong = next(c for c in ('000000', '111111', '222222') if c not in {code(o, setup['secret']) for o in (-1, 0, 1)})
        self.assertError(self.enable(wrong), 400, 'not right')

        done = self.enable(code(secret=setup['secret']))
        self.assertEqual(done.status_code, 200)
        codes = done.json()['recoveryCodes']
        self.assertEqual(len(set(codes)), 10)
        self.assertIn(COOKIE, done.cookies)
        self.assertEqual(mail.outbox[-1].subject, 'Two-step sign-in is on for your ProShop admin account')

        # The new session is good for admin work; the old one is not.
        new = self.as_token(done.json()['token'])
        self.assertEqual(new.get('/api/users/').status_code, 200)
        self.assertEqual(self.c.get('/api/users/').status_code, 403)
        # Already on: setting up again isn't possible from a session.
        self.assertEqual(new.post('/api/users/two-factor/setup/').json()['code'], 'two_factor_on')
        # The code used to turn it on can't be used again to sign in.
        ticket = self.login('admin@shop.test').json()['ticket']
        self.assertEqual(self.client.post('/api/users/login/code/', {'ticket': ticket, 'code': code(secret=setup['secret'])}).status_code, 401)

    def as_token(self, token):
        from rest_framework.test import APIClient
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        return client

    def test_enable_needs_a_setup_first(self):
        self.assertError(self.enable('123456'), 400, 'Start the setup again')

    def test_new_recovery_codes(self):
        TwoFactor.objects.create(user=self.admin, secret=ADMIN_SECRET, confirmed=True)
        c = self.as_user(self.admin)
        self.assertError(c.post('/api/users/two-factor/recovery-codes/', {'password': 'wrong'}), 400, 'not right')
        first = c.post('/api/users/two-factor/recovery-codes/', {'password': PASSWORD}).json()['recoveryCodes']
        second = c.post('/api/users/two-factor/recovery-codes/', {'password': PASSWORD}).json()['recoveryCodes']
        record = TwoFactor.objects.get(user=self.admin)
        self.assertFalse(two_factor.check_code(self.admin, record, first[0]))
        self.assertTrue(two_factor.check_code(self.admin, record, second[0]))

    def test_password_change_keeps_the_admin_verified(self):
        TwoFactor.objects.create(user=self.admin, secret=ADMIN_SECRET, confirmed=True)
        c = self.as_user(self.admin)
        r = c.put('/api/users/profile/update/', {'name': 'Admin', 'email': 'admin@shop.test',
                                                 'password': 'Brand-New-Pass-42', 'currentPassword': PASSWORD})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.as_token(r.json()['token']).get('/api/users/').status_code, 200)


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class DjangoAdminTest(ApiTest):
    def post_login(self, **extra):
        # A real browser form, not the API's JSON.
        return self.client.post(reverse('admin:login'), {'username': 'boss@shop.test', 'password': PASSWORD, **extra}, format='multipart')

    def setUp(self):
        super().setUp()
        self.boss = self.make_user('boss@shop.test', is_staff=True, is_superuser=True)

    def test_needs_two_step_turned_on(self):
        response = self.post_login(code='123456')
        self.assertContains(response, 'Turn on two-step sign-in first')
        self.assertNotIn('_auth_user_id', self.client.session)

    def test_needs_the_right_code(self):
        TwoFactor.objects.create(user=self.boss, secret=ADMIN_SECRET, confirmed=True)
        self.assertContains(self.post_login(), 'authenticator code is not right')
        self.assertContains(self.client.get(reverse('admin:login')), 'Authenticator code')
        response = self.post_login(code=code())
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.client.get(reverse('admin:index')).status_code, 200)

    def test_reset_from_django_admin(self):
        TwoFactor.objects.create(user=self.boss, secret=ADMIN_SECRET, confirmed=True)
        self.post_login(code=code())
        other = self.make_admin()
        page = self.client.get(reverse('admin:base_twofactor_changelist'))
        self.assertContains(page, other.email)
        self.assertNotContains(page, ADMIN_SECRET)
        self.client.post(reverse('admin:base_twofactor_delete', args=[other.pk]), {'post': 'yes'}, format='multipart')
        self.assertFalse(TwoFactor.objects.filter(user=other).exists())


class ExpiryTest(ApiTest):
    def test_lockout_ends(self):
        admin = self.make_admin()
        for _ in range(10):
            two_factor.count_wrong_code(admin)
        self.assertTrue(two_factor.codes_locked(admin))
        from django.core.cache import cache
        cache.delete(f'two-factor-failures-{admin.pk}')
        self.assertFalse(two_factor.codes_locked(admin))
        self.assertTrue(two_factor.check_code(admin, two_factor.enrolled(admin), code()))
