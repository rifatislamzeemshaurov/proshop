from io import BytesIO
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from PIL import Image

from base.models import Order, OrderItem, Product, Review

from .helpers import ApiTest


def picture(fmt='JPEG', size=(60, 40), mode='RGB', **save):
    out = BytesIO()
    color = {'RGB': 'red', 'RGBA': (255, 0, 0, 100), 'L': 90}[mode]
    Image.new(mode, size, color).save(out, fmt, **save)
    return out.getvalue()


class Catalog(ApiTest):
    LIST_FIELDS = {'_id', 'name', 'image', 'brand', 'category', 'description',
                   'rating', 'numReviews', 'price', 'countInStock', 'createdAt'}

    def test_shape_matches_the_storefront(self):
        self.make_product(image='a.jpg', rating='4.5')
        body = self.client.get('/api/products/').json()
        self.assertEqual(set(body), {'products', 'page', 'pages'})
        product = body['products'][0]
        self.assertEqual(set(product), self.LIST_FIELDS)
        self.assertEqual((product['image'], product['price'], product['rating']), ('/images/a.jpg', '20.00', '4.50'))

    def test_pages_of_eight_newest_first_and_clamped(self):
        for i in range(20):
            self.make_product(f'P{i}')
        get = lambda q='': self.client.get(f'/api/products/{q}').json()
        self.assertEqual([p['name'] for p in get()['products']], ['P19', 'P18', 'P17', 'P16', 'P15', 'P14', 'P13', 'P12'])
        self.assertEqual((get()['page'], get()['pages']), (1, 3))
        self.assertEqual([p['name'] for p in get('?page=3')['products']], ['P3', 'P2', 'P1', 'P0'])
        for q, page in [('?page=99', 3), ('?page=0', 1), ('?page=-5', 1), ('?page=abc', 1), ('?page=', 1), ('?page=1e9', 1)]:
            self.assertEqual(get(q)['page'], page, q)

    def test_empty_catalog(self):
        self.assertEqual(self.client.get('/api/products/').json(), {'products': [], 'page': 1, 'pages': 1})
        for path in ('all/', 'top/', 'categories/'):
            self.assertEqual(self.client.get(f'/api/products/{path}').json(), [])

    def test_search_and_category(self):
        self.make_product('Echo Dot', category='Smart Home')
        self.make_product('Headphones', category='Audio')
        names = lambda q: [p['name'] for p in self.client.get(f'/api/products/{q}').json()['products']]
        self.assertEqual(names('?keyword=ECHO'), ['Echo Dot'])
        self.assertEqual(names('?category=audio'), ['Headphones'])
        self.assertEqual(names('?category=ALL'), ['Headphones', 'Echo Dot'])
        self.assertEqual(names("?keyword=' OR 1=1 --"), [])
        self.assertEqual(names('?keyword=%25'), [])  # % is a letter here, not a wildcard
        self.assertEqual(names('?keyword=' + 'x' * 5000), [])
        self.assertEqual(self.client.get('/api/products/categories/').json(), ['Audio', 'Smart Home'])

    def test_top(self):
        for i, rating in enumerate(['5', '4.2', '3.9', '4.9', '4', '4.1', '4.4']):
            self.make_product(f'P{i}', rating=rating)
        self.assertEqual([p['name'] for p in self.client.get('/api/products/top/').json()], ['P0', 'P3', 'P6', 'P1', 'P5'])

    def test_detail_and_missing(self):
        product = self.make_product()
        user = self.make_user()
        Review.objects.create(product=product, user=user, name='B', rating=4, comment='ok')
        body = self.client.get(f'/api/products/{product.pk}/').json()
        self.assertEqual(set(body), self.LIST_FIELDS)  # reviews come a page at a time, from /reviews/
        for pk in ('9999', 'abc', '0', '-1', '99999999999999999999'):
            self.assertIn(self.client.get(f'/api/products/{pk}/').status_code, (404,), pk)

    def test_query_count_does_not_grow(self):
        for i in range(8):
            p = self.make_product(f'P{i}')
            Review.objects.create(product=p, rating=5)
        for path, queries in [('', 2), ('all/', 1), ('top/', 1), ('categories/', 1), (f'{p.pk}/', 1), (f'{p.pk}/reviews/', 3)]:
            with self.assertNumQueries(queries):
                self.client.get(f'/api/products/{path}')

    def test_visitors_may_be_served_from_the_cdn_but_admins_may_not(self):
        self.make_product()
        self.assertIn('s-maxage=30', self.client.get('/api/products/all/')['Cache-Control'])
        self.assertEqual(self.as_user(self.make_admin()).get('/api/products/all/')['Cache-Control'], 'private, no-store')
        self.assertEqual(self.client.get('/api/products/999/')['Cache-Control'], 'private, no-store')

    def test_unchanged_answers_cost_nothing(self):
        self.make_product()
        etag = self.client.get('/api/products/all/')['ETag']
        self.assertEqual(self.client.get('/api/products/all/', headers={'If-None-Match': etag}).status_code, 304)


class ProductAdmin(ApiTest):
    GOOD = {'name': 'Lamp', 'brand': 'Lux', 'category': ' Home ', 'price': '12.50', 'countInStock': '3', 'description': ''}

    def test_only_admins(self):
        p = self.make_product()
        for client in (self.client, self.as_user(self.make_user())):
            for method, path in [('post', 'create/'), ('put', f'update/{p.pk}/'), ('delete', f'delete/{p.pk}/'), ('post', 'upload/')]:
                self.assertIn(getattr(client, method)(f'/api/products/{path}').status_code, (401, 403))
        self.assertTrue(Product.objects.filter(pk=p.pk).exists())

    def test_create_update_delete(self):
        c = self.as_user(self.make_admin())
        r = c.post('/api/products/create/', self.GOOD)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()['category'], r.json()['price'], r.json()['rating']), ('Home', '12.50', '0.00'))
        pk = r.json()['_id']
        r = c.put(f'/api/products/update/{pk}/', {**self.GOOD, 'price': 99999.99, 'countInStock': 0})
        self.assertEqual((r.json()['price'], r.json()['countInStock']), ('99999.99', 0))
        self.assertEqual(c.delete(f'/api/products/delete/{pk}/').status_code, 200)
        self.assertEqual(c.put(f'/api/products/update/{pk}/', self.GOOD).status_code, 404)

    def test_validation(self):
        c = self.as_user(self.make_admin())
        for change, text in [
            ({'name': ''}, 'Name is required'), ({'brand': 'x' * 201}, 'Brand is required'), ({'category': None}, 'Category is required'),
            ({'price': '0.49'}, 'Price must be'), ({'price': 'NaN'}, 'Price must be'), ({'price': '1e999'}, 'Price must be'),
            ({'price': '100000'}, 'Price must be'), ({'price': ''}, 'Price must be'),
            ({'countInStock': '-1'}, 'Stock must be'), ({'countInStock': '1.5'}, 'Stock must be'), ({'countInStock': ''}, 'Stock must be'),
        ]:
            self.assertError(c.post('/api/products/create/', {**self.GOOD, **change}), 400, text)

    def test_protected_fields_cannot_be_set(self):
        c = self.as_user(self.make_admin())
        r = c.post('/api/products/create/', {**self.GOOD, '_id': 77, 'rating': 5, 'numReviews': 999, 'image': '../../etc/passwd'})
        self.assertEqual((r.json()['rating'], r.json()['numReviews'], r.json()['image']), ('0.00', 0, '/images/placeholder.png'))

    def test_the_database_itself_refuses_bad_numbers(self):
        for bad in ({'price': '-1'}, {'countInStock': -1}, {'rating': '9'}):
            with self.assertRaises(IntegrityError), transaction.atomic():
                self.make_product(**bad)


class ImageUpload(ApiTest):
    def setUp(self):
        super().setUp()
        self.product = self.make_product()
        self.admin = self.as_user(self.make_admin())

    def upload(self, data, name='x.jpg', product=None, content_type='image/jpeg'):
        return self.admin.post('/api/products/upload/', {
            'product_id': self.product.pk if product is None else product,
            'image': SimpleUploadedFile(name, data, content_type)}, format='multipart')

    def stored(self):
        self.product.refresh_from_db()
        with self.product.image.open() as f:
            return f.read()

    def test_every_format_becomes_a_small_webp_with_a_random_name(self):
        for data in (picture(), picture('PNG'), picture('PNG', mode='RGBA'), picture('WEBP'), picture('PNG', mode='L')):
            r = self.upload(data, '../../evil name.php')
            self.assertEqual(r.status_code, 200, r.content)
            self.assertRegex(r.json()['image'], r'^/images/[0-9a-f]{32}\.webp$')
            self.assertEqual(Image.open(BytesIO(self.stored())).format, 'WEBP')

    def test_large_pictures_are_scaled_down(self):
        self.upload(picture(size=(4000, 3000)))
        self.assertEqual(max(Image.open(BytesIO(self.stored())).size), 1400)

    def test_hidden_content_does_not_survive(self):
        exif = Image.Exif()
        exif[0x010e] = 'SECRET-GPS'
        self.upload(picture(exif=exif) + b'<script>alert(1)</script><?php system($_GET[0]); ?>')
        data = self.stored()
        for needle in (b'SECRET-GPS', b'<script', b'<?php'):
            self.assertNotIn(needle, data)

    def test_transparency_is_kept(self):
        self.upload(picture('PNG', mode='RGBA'))
        self.assertEqual(Image.open(BytesIO(self.stored())).mode, 'RGBA')

    def test_everything_else_is_refused(self):
        svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
        for data in (svg, b'', b'not an image', b'<html></html>', picture('GIF'), picture('BMP'), picture('TIFF'), picture()[:100]):
            self.assertError(self.upload(data), 400)
        self.product.refresh_from_db()
        self.assertEqual(self.product.image.name, 'placeholder.png')

    def test_decompression_bomb(self):
        out = BytesIO()
        Image.new('1', (30000, 30000)).save(out, 'PNG')
        self.assertLess(len(out.getvalue()), 5 * 1024 * 1024)
        self.assertError(self.upload(out.getvalue()), 400)

    def test_too_big(self):
        self.assertError(self.upload(picture() + b'0' * (5 * 1024 * 1024)), 400, '5 MB')

    def test_unknown_product(self):
        for pk in ('9999', 'abc', '', '-1', '²'):
            self.assertEqual(self.upload(picture(), product=pk).status_code, 404, pk)

    def test_no_file(self):
        r = self.admin.post('/api/products/upload/', {'product_id': self.product.pk}, format='multipart')
        self.assertError(r, 400, '5 MB')


class Reviews(ApiTest):
    def review(self, product, user, **changes):
        return self.as_user(user).post(f'/api/products/{product.pk}/reviews/', {'rating': 4, 'comment': 'Nice', **changes})

    def test_saved_and_counted(self):
        p = self.make_product()
        self.assertEqual(self.review(p, self.make_user(), title='Good').status_code, 200)
        self.review(p, self.make_user('b@shop.test'), rating=5)
        p.refresh_from_db()
        self.assertEqual((str(p.rating), p.numReviews), ('4.50', 2))
        body = self.client.get(f'/api/products/{p.pk}/reviews/').json()['reviews']
        self.assertEqual([(r['rating'], r['title'], r['name']) for r in body], [(5, '', 'Buyer'), (4, 'Good', 'Buyer')])

    @mock.patch('base.views.product_views.REVIEWS_PER_PAGE', 4)
    def test_a_page_at_a_time_newest_first_with_the_summary(self):
        p = self.make_product()
        for i, rating in enumerate([5, 4, 4, 3, 5, 1]):
            Review.objects.create(product=p, name=f'R{i}', rating=rating, comment='x')
        url = f'/api/products/{p.pk}/reviews/'
        first = self.client.get(url).json()
        self.assertEqual([r['name'] for r in first['reviews']], ['R5', 'R4', 'R3', 'R2'])
        self.assertEqual((first['page'], first['pages'], first['count'], first['average']), (1, 2, 6, 3.67))
        self.assertEqual(first['ratings'], {'5': 2, '4': 2, '3': 1, '2': 0, '1': 1})
        # No account ids leak through public reviews.
        self.assertEqual(set(first['reviews'][0]), {'_id', 'name', 'rating', 'title', 'comment', 'verified', 'helpful', 'createdAt'})
        second = self.client.get(f'{url}?page=2').json()
        self.assertEqual([r['name'] for r in second['reviews']], ['R1', 'R0'])
        self.assertEqual(second['ratings'], first['ratings'])
        self.assertEqual(self.client.get(f'{url}?page=3').json()['reviews'], [])
        for bad in ('0', '-4', 'x', '', '9' * 5000):
            self.assertEqual(self.client.get(f'{url}?page={bad}').json()['page'], 1, bad[:10])

    def test_reviews_of_a_product_nobody_reviewed_or_that_does_not_exist(self):
        p = self.make_product()
        self.assertEqual(self.client.get(f'/api/products/{p.pk}/reviews/').json(),
                         {'reviews': [], 'page': 1, 'pages': 1, 'count': 0, 'average': 0,
                          'ratings': {'5': 0, '4': 0, '3': 0, '2': 0, '1': 0}})
        self.assertEqual(self.client.get('/api/products/999/reviews/').status_code, 404)

    def test_visitors_may_get_reviews_from_the_cdn_but_customers_may_not(self):
        p, user = self.make_product(), self.make_user()
        self.review(p, user)
        self.assertIn('s-maxage=30', self.client.get(f'/api/products/{p.pk}/reviews/')['Cache-Control'])
        self.assertEqual(self.as_user(user).get(f'/api/products/{p.pk}/reviews/')['Cache-Control'], 'private, no-store')

    def test_reading_reviews_is_not_limited_like_writing_them(self):
        p = self.make_product()
        for _ in range(30):  # more than the 20 an hour allowed for posting
            self.assertEqual(self.client.get(f'/api/products/{p.pk}/reviews/').status_code, 200)

    def test_one_per_customer(self):
        p, user = self.make_product(), self.make_user()
        self.review(p, user)
        self.assertError(self.review(p, user), 400, 'already reviewed')
        with self.assertRaises(IntegrityError), transaction.atomic():
            Review.objects.create(product=p, user=user, rating=1)

    def test_bad_input(self):
        p, user = self.make_product(), self.make_user()
        for change in ({'rating': 0}, {'rating': 6}, {'rating': -5}, {'rating': 1000}, {'rating': 'x'}, {'rating': None},
                       {'comment': ''}, {'comment': 'x' * 2001}, {'title': 'x' * 121}):
            self.assertError(self.review(p, user, **change), 400)
        self.assertEqual(Review.objects.count(), 0)

    def test_must_be_signed_in_and_product_must_exist(self):
        p = self.make_product()
        self.assertEqual(self.client.post(f'/api/products/{p.pk}/reviews/', {'rating': 5, 'comment': 'x'}).status_code, 401)
        p.delete()
        self.assertEqual(self.as_user(self.make_user()).post('/api/products/999/reviews/', {'rating': 5, 'comment': 'x'}).status_code, 404)

    def test_verified_only_after_paying_for_it(self):
        p, user = self.make_product(), self.make_user()
        order = Order.objects.create(user=user)
        OrderItem.objects.create(order=order, product=p, qty=1)
        self.review(p, user, verified=True)
        self.assertFalse(Review.objects.get().verified)
        Review.objects.all().delete()
        Order.objects.update(isPaid=True)
        self.review(p, user)
        self.assertTrue(Review.objects.get().verified)
