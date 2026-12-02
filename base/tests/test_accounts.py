from datetime import timedelta
from unittest import mock

from django.contrib.auth.models import User
from django.core import mail, signing
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from base.auth import make_link_token
from base.models import PendingActivation, RevokedToken

from .helpers import COOKIE, PASSWORD, ApiTest

NEW = {'name': 'Rina', 'email': 'rina@shop.test', 'password': PASSWORD}


class Registration(ApiTest):
    def register(self, **changes):
        return self.client.post('/api/users/register/', {**NEW, **changes})

    def activate(self, token):
        return self.client.post('/api/users/activate/', {'token': token})

    def test_new_account_is_inactive_and_gets_a_link(self):
        r = self.register()
        self.assertEqual(r.status_code, 201)
        self.assertNotIn('token', r.json())
        self.assertNotIn(COOKIE, r.cookies)
        user = User.objects.get(email=NEW['email'])
        self.assertFalse(user.is_active)
        self.assertEqual(mail.outbox[0].to, [NEW['email']])
        self.assertEqual(self.last_link()[0], '/activate')

    def test_cannot_sign_in_until_activated(self):
        self.register()
        r = self.login(NEW['email'])
        self.assertError(r, 403, 'activate your account')
        self.assertEqual(r.json()['code'], 'inactive')

    def test_wrong_password_on_inactive_account_says_nothing_about_it(self):
        self.register()
        self.assertError(self.login(NEW['email'], 'nope'), 401, 'Invalid email or password')

    def test_link_activates_the_account(self):
        self.register()
        self.assertEqual(self.activate(self.last_link()[1]).status_code, 200)
        self.assertEqual(self.login(NEW['email']).status_code, 200)
        self.assertFalse(PendingActivation.objects.exists())

    def test_opening_the_link_twice_is_harmless(self):
        self.register()
        token = self.last_link()[1]
        self.activate(token)
        self.assertEqual(self.activate(token).status_code, 200)

    def test_tampered_and_garbage_links_are_refused(self):
        self.register()
        token = self.last_link()[1]
        for bad in (token[:-2] + 'xx', 'abc', 'a:b:c', '', '\x00', 'x' * 700):
            self.assertEqual(self.activate(bad).status_code, 400, bad[:20])
        self.assertFalse(User.objects.get(email=NEW['email']).is_active)

    def test_link_expires(self):
        self.register()
        token = self.last_link()[1]
        with mock.patch('django.core.signing.time.time', return_value=__import__('time').time() + 25 * 3600):
            self.assertError(self.activate(token), 400, 'expired')

    def test_link_of_another_purpose_is_refused(self):
        user = self.make_user(is_active=False)
        PendingActivation.objects.create(user=user)
        self.assertEqual(self.activate(make_link_token(user, 'reset')).status_code, 400)

    def test_registering_again_replaces_the_unconfirmed_attempt(self):
        """Someone squatting on your address must not keep a working password or link."""
        self.register(password='Attacker-Pass-1')
        attacker_link = self.last_link()[1]
        self.register()
        self.assertEqual(self.activate(attacker_link).status_code, 400)
        self.assertEqual(self.activate(self.last_link()[1]).status_code, 200)
        self.assertEqual(self.login(NEW['email'], 'Attacker-Pass-1').status_code, 401)
        self.assertEqual(self.login(NEW['email']).status_code, 200)
        self.assertEqual(User.objects.filter(email=NEW['email']).count(), 1)

    def test_taken_address_gets_the_same_answer_and_a_different_email(self):
        fresh = self.register().json()['detail']
        self.make_user('rina2@shop.test')
        taken = self.register(email='rina2@shop.test', password='Other-Pass-99').json()['detail']
        self.assertEqual(fresh.replace('rina@', ''), taken.replace('rina2@', ''))
        self.assertIn('already have', mail.outbox[-1].subject)
        self.assertEqual(self.login('rina2@shop.test').status_code, 200)  # password untouched

    def test_email_is_case_insensitive(self):
        self.make_user('rina@shop.test')
        self.register(email='RINA@Shop.Test')
        self.assertEqual(User.objects.count(), 1)

    def test_weak_or_invalid_input_is_refused(self):
        for change, text in [
            ({'password': 'short1!'}, 'too short'), ({'password': 'password123'}, 'too common'),
            ({'password': '4820481204'}, 'numeric'), ({'password': 'rina@shop.test'}, 'similar'),
            ({'email': 'nope'}, 'valid email'), ({'email': ''}, 'valid email'), ({'name': ''}, 'name'),
            ({'name': 'x' * 151}, 'name'), ({'password': 'x' * 200}, 'password'),
        ]:
            r = self.register(**change)
            self.assertEqual(r.status_code, 400, change)
            self.assertIn(text.lower(), r.json()['detail'].lower())
        self.assertEqual(User.objects.count(), 0)

    def test_malformed_bodies_do_not_crash(self):
        for body in ([], 'x', 5, None, {}, {'email': {'a': 1}, 'name': [], 'password': {}}):
            r = self.client.post('/api/users/register/', body, format='json')
            self.assertEqual(r.status_code, 400, body)
        r = self.client.post('/api/users/register/', '{bad json', content_type='application/json')
        self.assertEqual(r.status_code, 400)

    def test_cannot_make_yourself_admin(self):
        self.register(is_staff=True, isAdmin=True, is_superuser=True, is_active=True)
        user = User.objects.get(email=NEW['email'])
        self.assertFalse(user.is_staff or user.is_superuser or user.is_active)

    def test_nothing_is_kept_when_the_email_cannot_be_sent(self):
        with mock.patch('django.core.mail.EmailMultiAlternatives.send', side_effect=OSError('smtp down')):
            self.assertError(self.register(), 503, "couldn't send")
        self.assertFalse(User.objects.exists())

    def test_the_email_contains_no_text_chosen_by_the_visitor(self):
        self.register(name='Visit evil.example now')
        html = mail.outbox[0].alternatives[0].content
        self.assertNotIn('evil.example', mail.outbox[0].body + html + mail.outbox[0].subject)

    def test_one_mailbox_cannot_be_flooded(self):
        codes = [self.register().status_code for _ in range(6)]
        self.assertEqual(codes[:4], [201] * 4)
        self.assertEqual(codes[4:], [429] * 2)

    def test_disabled_account_cannot_be_reactivated(self):
        user = self.make_user('banned@shop.test')
        link = make_link_token(user, 'activate')
        User.objects.filter(pk=user.pk).update(is_active=False)
        self.assertEqual(self.activate(link).status_code, 400)
        self.client.post('/api/users/activate/resend/', {'email': 'banned@shop.test'})
        self.client.post('/api/users/password/forgot/', {'email': 'banned@shop.test'})
        self.assertEqual(mail.outbox, [])
        self.register(email='banned@shop.test')
        user.refresh_from_db()
        self.assertFalse(user.is_active)
        self.assertEqual(self.login('banned@shop.test').status_code, 401)

    def test_resend(self):
        self.register()
        r = self.client.post('/api/users/activate/resend/', {'email': NEW['email']})
        self.assertEqual(len(mail.outbox), 2)
        unknown = self.client.post('/api/users/activate/resend/', {'email': 'ghost@shop.test'})
        self.assertEqual((r.status_code, r.json()), (unknown.status_code, unknown.json()))
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(self.activate(self.last_link()[1]).status_code, 200)


class SigningIn(ApiTest):
    def test_response_and_cookie(self):
        self.make_user()
        r = self.login()
        self.assertEqual(r.status_code, 200)
        self.assertEqual(set(r.json()), {'id', '_id', 'username', 'email', 'name', 'isAdmin', 'token'})
        cookie = r.cookies[COOKIE]
        self.assertTrue(cookie['httponly'] and cookie['secure'])
        self.assertEqual((cookie['samesite'], cookie['path']), ('Strict', '/api/users/'))
        self.assertEqual(r['Cache-Control'], 'private, no-store')

    def test_any_letter_case(self):
        self.make_user()
        self.assertEqual(self.login('BUYER@shop.test').status_code, 200)

    def test_unknown_and_wrong_look_identical(self):
        self.make_user()
        a, b = self.login(password='wrong'), self.login('ghost@shop.test', 'wrong')
        self.assertEqual((a.status_code, a.json()), (b.status_code, b.json()))
        self.assertEqual(a.status_code, 401)

    @override_settings(LOGIN_MAX_FAILURES=3)
    def test_account_pauses_after_repeated_failures_from_any_address(self):
        self.make_user()
        for i in range(3):
            self.login(password='wrong', **{'X-Forwarded-For': f'10.0.0.{i}'})
        self.assertError(self.login(), 429, 'Too many attempts')  # even with the right password
        from django.contrib.auth import authenticate
        self.assertIsNone(authenticate(None, username='buyer@shop.test', password=PASSWORD))  # Django admin too

    @override_settings(LOGIN_MAX_FAILURES=3)
    def test_success_resets_the_counter(self):
        self.make_user()
        for _ in range(3):
            self.login(password='wrong')
            self.login(password='wrong')
            self.assertEqual(self.login().status_code, 200)

    def test_one_visitor_is_limited(self):
        codes = {self.login(f'u{i}@shop.test', 'x').status_code for i in range(25)}
        self.assertIn(429, codes)

    @override_settings(REST_FRAMEWORK={'NUM_PROXIES': 2})
    def test_forged_forwarded_for_does_not_dodge_the_limit(self):
        from rest_framework.settings import api_settings
        api_settings.reload()
        self.addCleanup(api_settings.reload)
        from rest_framework.throttling import BaseThrottle
        ident = lambda xff: BaseThrottle().get_ident(mock.Mock(headers={'x-forwarded-for': xff}, META={}))
        # client-forged part, real viewer added by CloudFront, CloudFront added by the load balancer
        self.assertEqual(ident('1.1.1.1, 203.0.113.9, 130.176.0.1'), '203.0.113.9')
        self.assertEqual(ident('9.9.9.9, 8.8.8.8, 203.0.113.9, 130.176.0.1'), '203.0.113.9')

    def test_stale_token_does_not_block_signing_in(self):
        self.make_user()
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION='Bearer rubbish')
        self.assertEqual(self.login(client=client).status_code, 200)

    def test_refresh_and_logout(self):
        self.make_user()
        self.login()
        r = self.client.post('/api/users/token/refresh/')
        self.assertEqual(r.status_code, 200)
        me = APIClient()
        me.credentials(HTTP_AUTHORIZATION=f"Bearer {r.json()['token']}")
        self.assertEqual(me.get('/api/users/profile/').json()['email'], 'buyer@shop.test')

        stolen = self.client.cookies[COOKIE].value
        self.assertEqual(self.client.post('/api/users/logout/').status_code, 204)
        thief = APIClient()
        thief.cookies[COOKIE] = stolen
        self.assertEqual(thief.post('/api/users/token/refresh/').status_code, 401)

    def test_refresh_without_or_with_bad_cookie(self):
        self.assertEqual(self.client.post('/api/users/token/refresh/').status_code, 401)
        self.client.cookies[COOKIE] = 'garbage'
        self.assertEqual(self.client.post('/api/users/token/refresh/').status_code, 401)

    def test_access_token_is_not_a_refresh_token(self):
        user = self.make_user()
        self.client.cookies[COOKIE] = str(RefreshToken.for_user(user).access_token)
        self.assertEqual(self.client.post('/api/users/token/refresh/').status_code, 401)
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {RefreshToken.for_user(user)}')
        self.assertEqual(client.get('/api/users/profile/').status_code, 401)

    def test_other_sites_cannot_use_the_cookie(self):
        self.make_user()
        self.login()
        for site in ('cross-site', 'same-site'):
            for path in ('token/refresh', 'logout'):
                r = self.client.post(f'/api/users/{path}/', headers={'Sec-Fetch-Site': site})
                self.assertEqual(r.status_code, 403)
        self.assertEqual(self.client.post('/api/users/token/refresh/', headers={'Sec-Fetch-Site': 'same-origin'}).status_code, 200)

    def test_disabling_an_account_ends_its_session(self):
        user = self.make_user()
        self.login()
        User.objects.filter(pk=user.pk).update(is_active=False)
        self.assertEqual(self.client.post('/api/users/token/refresh/').status_code, 401)
        self.assertEqual(self.as_user(user).get('/api/users/profile/').status_code, 401)

    def test_expired_revocations_are_cleaned_up(self):
        RevokedToken.objects.create(jti='old', expiresAt=timezone.now() - timedelta(days=1))
        self.make_user()
        self.login()
        self.client.post('/api/users/logout/')
        self.assertFalse(RevokedToken.objects.filter(jti='old').exists())

    @override_settings(PASSWORD_HASHERS=['base.auth.PasswordHasher', 'django.contrib.auth.hashers.PBKDF2PasswordHasher'])
    def test_old_passwords_still_work_and_are_upgraded(self):
        from django.contrib.auth.hashers import make_password
        user = User.objects.create(email='old@shop.test', password=make_password(PASSWORD, hasher='pbkdf2_sha256'))
        self.assertEqual(self.login('old@shop.test').status_code, 200)
        user.refresh_from_db()
        self.assertTrue(user.password.startswith('argon2$argon2id$v=19$m=19456,t=2,p=1$'))
        self.assertEqual(self.login('old@shop.test').status_code, 200)


class ForgottenPassword(ApiTest):
    NEW_PASSWORD = 'Brand-New-Pass-7'

    def forgot(self, email='buyer@shop.test'):
        return self.client.post('/api/users/password/forgot/', {'email': email})

    def reset(self, token, password=NEW_PASSWORD):
        return self.client.post('/api/users/password/reset/', {'token': token, 'password': password})

    def test_whole_flow(self):
        self.make_user()
        self.assertEqual(self.forgot().status_code, 200)
        path, token = self.last_link()
        self.assertEqual((path, mail.outbox[-1].to), ('/reset-password', ['buyer@shop.test']))
        self.assertEqual(self.client.post('/api/users/password/check/', {'token': token}).status_code, 200)
        self.assertEqual(self.reset(token).status_code, 200)
        self.assertEqual(self.login().status_code, 401)
        self.assertEqual(self.login(password=self.NEW_PASSWORD).status_code, 200)
        self.assertIn('was changed', mail.outbox[-1].subject)

    def test_same_answer_for_unknown_addresses(self):
        self.make_user()
        a, b = self.forgot(), self.forgot('ghost@shop.test')
        self.assertEqual((a.status_code, a.json()), (b.status_code, b.json()))
        self.assertEqual(len(mail.outbox), 1)

    def test_failed_delivery_is_not_revealed(self):
        self.make_user()
        mock.patch.stopall()
        with mock.patch('base.emails._pool.submit', side_effect=lambda run: run()), \
                mock.patch('django.core.mail.EmailMultiAlternatives.send', side_effect=OSError), \
                self.assertLogs('base.emails', 'ERROR'):
            self.assertEqual(self.forgot().status_code, 200)

    def test_link_works_once(self):
        self.make_user()
        self.forgot()
        token = self.last_link()[1]
        self.reset(token)
        self.assertError(self.reset(token, 'Another-Pass-88'), 400, 'invalid or has expired')
        self.assertEqual(self.client.post('/api/users/password/check/', {'token': token}).status_code, 400)

    def test_link_expires_after_thirty_minutes(self):
        self.make_user()
        self.forgot()
        token = self.last_link()[1]
        with mock.patch('django.core.signing.time.time', return_value=__import__('time').time() + 31 * 60):
            self.assertEqual(self.reset(token).status_code, 400)
        self.assertEqual(self.reset(token).status_code, 200)

    def test_signing_in_cancels_the_link(self):
        self.make_user()
        self.forgot()
        token = self.last_link()[1]
        self.login()
        self.assertEqual(self.reset(token).status_code, 400)

    def test_link_for_one_account_cannot_reset_another(self):
        user, other = self.make_user(), self.make_user('victim@shop.test')
        token = make_link_token(user, 'reset')
        payload = signing.loads(token, salt='proshop.link.reset')
        forged = signing.dumps([other.pk, *payload[1:]], key='guess', salt='proshop.link.reset')
        self.assertEqual(self.reset(forged).status_code, 400)
        self.assertEqual(self.reset(make_link_token(user, 'activate')).status_code, 400)

    def test_weak_password_is_refused_and_the_link_survives(self):
        self.make_user()
        self.forgot()
        token = self.last_link()[1]
        self.assertError(self.reset(token, 'password'), 400, 'too common')
        self.assertEqual(self.reset(token).status_code, 200)

    def test_every_existing_session_ends(self):
        user = self.make_user()
        self.login()
        access = self.as_user(user)
        self.assertEqual(access.get('/api/users/profile/').status_code, 200)
        user.refresh_from_db()
        self.reset(make_link_token(user, 'reset'))
        self.assertEqual(self.client.post('/api/users/token/refresh/').status_code, 401)
        self.assertEqual(access.get('/api/users/profile/').status_code, 401)

    @override_settings(LOGIN_MAX_FAILURES=2)
    def test_reset_unlocks_a_paused_account(self):
        self.make_user()
        self.login(password='x')
        self.login(password='x')
        self.assertEqual(self.login().status_code, 429)
        self.forgot()
        self.reset(self.last_link()[1])
        self.assertEqual(self.login(password=self.NEW_PASSWORD).status_code, 200)

    def test_unconfirmed_account_gets_its_activation_link_instead(self):
        self.client.post('/api/users/register/', NEW)
        self.forgot(NEW['email'])
        self.assertEqual(self.last_link()[0], '/activate')

    def test_one_mailbox_cannot_be_flooded(self):
        self.make_user()
        for _ in range(8):
            self.forgot()
        self.assertEqual(len(mail.outbox), 4)


class Profile(ApiTest):
    def update(self, user, **changes):
        body = {'name': 'Buyer', 'email': user.email, 'password': '', **changes}
        return self.as_user(user).put('/api/users/profile/update/', body)

    def test_name_needs_no_password(self):
        user = self.make_user()
        r = self.update(user, name='New Name')
        self.assertEqual((r.status_code, r.json()['name']), (200, 'New Name'))
        self.assertIn('token', r.json())

    def test_password_change_needs_the_current_one(self):
        user = self.make_user()
        self.assertError(self.update(user, password='Fresh-Pass-55'), 400, 'current password')
        self.assertError(self.update(user, password='Fresh-Pass-55', currentPassword='x'), 400, 'current password')
        r = self.update(user, password='Fresh-Pass-55', currentPassword=PASSWORD)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.login(password='Fresh-Pass-55').status_code, 200)
        # this device was handed a working session
        me = APIClient()
        me.credentials(HTTP_AUTHORIZATION=f"Bearer {r.json()['token']}")
        self.assertEqual(me.get('/api/users/profile/').status_code, 200)

    def test_weak_new_password(self):
        self.assertError(self.update(self.make_user(), password='12345678', currentPassword=PASSWORD), 400)

    def test_new_email_must_be_confirmed(self):
        user = self.make_user()
        self.assertError(self.update(user, email='new@shop.test'), 400, 'current password')
        r = self.update(user, email='New@Shop.test', currentPassword=PASSWORD)
        self.assertEqual((r.json()['email'], r.json()['pendingEmail']), ('buyer@shop.test', 'new@shop.test'))
        self.assertEqual(mail.outbox[-1].to, ['new@shop.test'])
        self.assertEqual(self.login().status_code, 200)

        self.client.post('/api/users/activate/', {'token': self.last_link()[1]})
        user.refresh_from_db()
        self.assertEqual((user.email, user.username), ('new@shop.test', 'new@shop.test'))
        self.assertEqual(self.login('new@shop.test').status_code, 200)

    def test_cannot_take_someone_elses_address(self):
        user = self.make_user()
        self.make_user('taken@shop.test')
        r = self.update(user, email='TAKEN@shop.test', currentPassword=PASSWORD)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(mail.outbox, [])
        # taken between asking and confirming
        late = make_link_token(user, 'email', 'late@shop.test')
        self.make_user('late@shop.test')
        self.assertEqual(self.client.post('/api/users/activate/', {'token': late}).status_code, 400)
        user.refresh_from_db()
        self.assertEqual(user.email, 'buyer@shop.test')

    def test_must_be_signed_in(self):
        for method, path in [('get', 'profile/'), ('put', 'profile/update/')]:
            self.assertEqual(getattr(self.client, method)(f'/api/users/{path}').status_code, 401)

    def test_bad_bodies(self):
        user = self.make_user()
        for body in ({}, [], {'name': 'x'}, {'name': None, 'email': 5}):
            r = self.as_user(user).put('/api/users/profile/update/', body)
            self.assertEqual(r.status_code, 400, body)


class AdminUsers(ApiTest):
    def test_customers_are_kept_out(self):
        user = self.make_user()
        for client in (self.client, self.as_user(user)):
            for method, path in [('get', ''), ('get', f'{user.pk}/'), ('put', f'update/{user.pk}/'), ('delete', f'delete/{user.pk}/')]:
                self.assertIn(getattr(client, method)(f'/api/users/{path}').status_code, (401, 403))

    def test_list_detail_and_unknown(self):
        admin = self.make_admin()
        c = self.as_user(admin)
        self.assertEqual(c.get('/api/users/').json()[0]['email'], admin.email)
        self.assertNotIn('password', c.get(f'/api/users/{admin.pk}/').content.decode())
        self.assertEqual(c.get('/api/users/9999/').status_code, 404)
        self.assertEqual(c.get('/api/users/abc/').status_code, 404)

    def test_update(self):
        admin, user = self.make_admin(), self.make_user()
        c = self.as_user(admin)
        put = lambda pk, **b: c.put(f'/api/users/update/{pk}/', {'name': 'N', 'email': 'n@shop.test', 'isAdmin': False, **b})
        self.assertEqual(put(user.pk, isAdmin=True).json()['isAdmin'], True)
        self.assertError(put(admin.pk, email=admin.email), 400, 'your own admin access')
        self.assertError(put(user.pk, email='ADMIN@shop.test'), 400, 'already uses')
        self.assertError(put(user.pk, email='nope'), 400, 'valid email')
        boss = User.objects.create_superuser('boss@shop.test', 'boss@shop.test', PASSWORD)
        self.assertError(put(boss.pk, email=boss.email), 400, 'Only a superuser')
        self.assertError(c.delete(f'/api/users/delete/{boss.pk}/'), 400, 'cannot delete')
        self.assertError(c.delete(f'/api/users/delete/{admin.pk}/'), 400, 'cannot delete')
        self.assertEqual(c.delete(f'/api/users/delete/{user.pk}/').status_code, 200)
        self.assertEqual(c.delete(f'/api/users/delete/{user.pk}/').status_code, 404)
