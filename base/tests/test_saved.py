from unittest import mock

from django.db import connection
from django.test.utils import CaptureQueriesContext

from base.models import SavedItem

from .helpers import ApiTest

URL = '/api/users/saved/'


class SaveForLater(ApiTest):
    def setUp(self):
        super().setUp()
        self.me = self.as_user(self.make_user())

    def save(self, product, client=None):
        return (client or self.me).post(URL, {'productId': product.pk})

    def names(self, client=None):
        return [item['product']['name'] for item in (client or self.me).get(URL).json()]

    def test_visitors_must_sign_in(self):
        p = self.make_product()
        self.assertEqual(self.client.get(URL).status_code, 401)
        self.assertEqual(self.save(p, self.client).status_code, 401)
        self.assertEqual(self.client.delete(f'{URL}{p.pk}/').status_code, 401)
        self.assertEqual(SavedItem.objects.count(), 0)

    def test_save_list_and_remove(self):
        a, b = self.make_product('A'), self.make_product('B')
        r = self.save(a)
        self.assertEqual(r.status_code, 201)
        self.assertEqual(set(r.json()), {'product', 'savedAt'})
        self.assertEqual((r.json()['product']['name'], r.json()['product']['price']), ('A', '20.00'))
        self.assertEqual(self.save(b).status_code, 201)
        self.assertEqual(self.save(a).status_code, 200)  # saving twice keeps one
        self.assertEqual(self.names(), ['B', 'A'])  # newest first
        self.assertEqual(self.me.delete(f'{URL}{a.pk}/').status_code, 204)
        self.assertEqual(self.me.delete(f'{URL}{a.pk}/').status_code, 204)  # already gone is fine too
        self.assertEqual(self.names(), ['B'])

    def test_each_customer_sees_and_changes_only_their_own(self):
        p = self.make_product()
        self.save(p)
        other = self.as_user(self.make_user('other@shop.test'))
        self.assertEqual(other.get(URL).json(), [])
        self.assertEqual(other.delete(f'{URL}{p.pk}/').status_code, 204)
        self.assertEqual(self.names(), ['Widget'])

    def test_bad_requests(self):
        for body in ({}, {'productId': 'x'}, {'productId': 0}, {'productId': -1}, {'productId': None},
                     {'productId': 10 ** 12}, {'productId': [1]}):
            self.assertError(self.me.post(URL, body), 400, 'Choose a product')
        self.assertError(self.me.post(URL, {'productId': 999}), 404)
        self.assertEqual(self.me.delete(f'{URL}abc/').status_code, 404)
        self.assertEqual(SavedItem.objects.count(), 0)

    def test_limit(self):
        a, b, c = (self.make_product(name) for name in 'ABC')
        with mock.patch('base.views.saved_views.MAX_SAVED', 2):
            self.save(a)
            self.save(b)
            self.assertError(self.save(c), 400, 'up to 2 items')
            self.assertEqual(self.save(a).status_code, 200)  # something already saved still answers
        self.assertEqual(SavedItem.objects.count(), 2)

    def test_deleted_products_and_accounts_take_their_saves_with_them(self):
        p, q = self.make_product('P'), self.make_product('Q')
        self.save(p)
        self.save(q)
        p.delete()
        self.assertEqual(self.names(), ['Q'])
        SavedItem.objects.get().user.delete()
        self.assertEqual(SavedItem.objects.count(), 0)

    def test_private_and_quick(self):
        for i in range(6):
            self.save(self.make_product(f'P{i}'))
        with CaptureQueriesContext(connection) as queries:
            r = self.me.get(URL)
        # The account, then the list with its products. (On PostgreSQL the rate limit keeps
        # its count in a cache table; those queries are the limiter's, not the list's.)
        own = [q['sql'] for q in queries if 'django_cache' not in q['sql'] and 'SAVEPOINT' not in q['sql']]
        self.assertEqual(len(own), 2, own)
        self.assertEqual(len(r.json()), 6)
        self.assertEqual(r['Cache-Control'], 'private, no-store')
