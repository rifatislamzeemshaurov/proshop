import hashlib
import hmac
import json
import time
from decimal import Decimal
from types import SimpleNamespace
from unittest import mock

import stripe
from django.test import override_settings

from base.models import Order, OrderItem, Product, ShippingAddress

from .helpers import ApiTest

ADDRESS = {'address': '1 Road', 'city': 'Dhaka', 'postalCode': '1207', 'country': 'Bangladesh'}


def intent(order=None, **changes):
    values = {'id': 'pi_1', 'status': 'succeeded', 'currency': 'usd', 'client_secret': 'pi_1_secret',
              'amount_received': int(order.totalPrice * 100) if order else 0}
    return SimpleNamespace(**{**values, **changes})


class OrderTest(ApiTest):
    def make_order(self, user, product=None, qty=1, total='20.00', **extra):
        extra = {'paymentMethod': 'Stripe', 'stripePaymentIntent': 'pi_1', **extra}
        order = Order.objects.create(user=user, totalPrice=Decimal(total), **extra)
        OrderItem.objects.create(order=order, product=product, name='Widget', qty=qty, price=20)
        ShippingAddress.objects.create(order=order, **ADDRESS)
        return order


class Reading(OrderTest):
    def test_my_orders_hides_unpaid_checkouts_and_other_people(self):
        me, other = self.make_user(), self.make_user('o@shop.test')
        paid = self.make_order(me, isPaid=True)
        self.make_order(me, stripePaymentIntent='pi_2')
        self.make_order(me, stripePaymentIntent=None)
        legacy = self.make_order(me, paymentMethod='PayPal', stripePaymentIntent=None)
        self.make_order(other, stripePaymentIntent='pi_3', isPaid=True)
        ids = [o['_id'] for o in self.as_user(me).get('/api/orders/myorders/').json()]
        self.assertEqual(ids, [legacy.pk, paid.pk])

    def test_detail_is_private(self):
        me, other = self.make_user(), self.make_user('o@shop.test')
        order = self.make_order(me, isPaid=True)
        body = self.as_user(me).get(f'/api/orders/{order.pk}/').json()
        self.assertEqual(body['shippingAddress']['city'], 'Dhaka')
        self.assertEqual(body['user']['email'], me.email)
        self.assertNotIn('stripePaymentIntent', body)
        stranger, missing = (self.as_user(other).get(f'/api/orders/{pk}/') for pk in (order.pk, 9999))
        self.assertEqual((stranger.status_code, stranger.json()), (missing.status_code, missing.json()))
        self.assertEqual(stranger.status_code, 404)
        self.assertEqual(self.as_user(self.make_admin()).get(f'/api/orders/{order.pk}/').status_code, 200)
        self.assertEqual(self.client.get(f'/api/orders/{order.pk}/').status_code, 401)
        self.assertEqual(self.as_user(me).get('/api/orders/abc/').status_code, 404)

    def test_admin_list(self):
        me, admin = self.make_user(), self.make_admin()
        order = self.make_order(me, isPaid=True)
        order2 = Order.objects.create(user=None)
        rows = self.as_user(admin).get('/api/orders/').json()
        self.assertEqual([r['_id'] for r in rows], [order2.pk, order.pk])
        self.assertEqual((rows[0]['user'], rows[0]['shippingAddress']), (None, False))
        self.assertEqual(self.as_user(me).get('/api/orders/').status_code, 403)

    def test_query_count_does_not_grow(self):
        me, admin = self.make_user(), self.make_admin()
        for i in range(6):
            self.make_order(me, isPaid=True, stripePaymentIntent=f'pi_{i}')
        mine, staff = self.as_user(me), self.as_user(admin)
        with self.assertNumQueries(3):  # who is asking, the orders, their items
            mine.get('/api/orders/myorders/')
        with self.assertNumQueries(4):  # plus the admin's two-step sign-in check
            staff.get('/api/orders/')

    def test_deliver(self):
        me, admin = self.make_user(), self.as_user(self.make_admin())
        order = self.make_order(me)
        self.assertError(admin.put(f'/api/orders/{order.pk}/deliver/'), 400, 'not been paid')
        Order.objects.update(isPaid=True)
        self.assertEqual(self.as_user(me).put(f'/api/orders/{order.pk}/deliver/').status_code, 403)
        self.assertEqual(admin.put(f'/api/orders/{order.pk}/deliver/').status_code, 200)
        order.refresh_from_db()
        first = order.deliveredAt
        self.assertTrue(order.isDelivered)
        admin.put(f'/api/orders/{order.pk}/deliver/')
        order.refresh_from_db()
        self.assertEqual(order.deliveredAt, first)


class Checkout(OrderTest):
    def setUp(self):
        super().setUp()
        self.user = self.make_user()
        self.product = self.make_product()
        patcher = mock.patch('base.views.payment_views.stripe.PaymentIntent')
        self.stripe = patcher.start()
        self.addCleanup(patcher.stop)
        self.stripe.create.return_value = intent()

    def checkout(self, items=None, address=ADDRESS, **extra):
        items = [{'id': str(self.product.pk), 'qty': 2}] if items is None else items
        return self.as_user(self.user).post('/api/orders/checkout/', {'items': items, 'shippingAddress': address, **extra})

    def test_prices_come_from_the_database(self):
        r = self.checkout([{'id': self.product.pk, 'qty': 2, 'price': 0.01}], total=1)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['clientSecret'], 'pi_1_secret')
        order = Order.objects.get()
        self.assertEqual((order.totalPrice, order.shippingPrice, order.isPaid), (Decimal('50.00'), Decimal('10.00'), False))
        self.assertEqual(self.stripe.create.call_args.kwargs['amount'], 5000)
        self.assertEqual(r.json()['order']['orderItems'][0]['price'], '20.00')

    def test_free_shipping_from_fifty(self):
        self.checkout([{'id': self.product.pk, 'qty': 3}])
        self.assertEqual(Order.objects.get().shippingPrice, 0)

    def test_repeated_lines_are_added_up(self):
        r = self.checkout([{'id': self.product.pk, 'qty': 3}, {'id': str(self.product.pk), 'qty': 3}])
        self.assertError(r, 400, 'Only 5 of Widget')

    def test_stock_rules(self):
        self.assertError(self.checkout([{'id': self.product.pk, 'qty': 6}]), 400, 'Only 5')
        Product.objects.update(countInStock=0)
        self.assertError(self.checkout(), 400, 'sold out')
        self.assertError(self.checkout([{'id': 9999, 'qty': 1}]), 400, 'no longer available')

    def test_bad_input_never_crashes(self):
        for items in ([], None, 'x', {}, [1], ['x'], [{}], [{'id': 1}], [{'id': 'x', 'qty': 1}], [{'id': 1, 'qty': 0}],
                      [{'id': 1, 'qty': -1}], [{'id': 1, 'qty': 10**30}], [{'id': 10**30, 'qty': 1}], [{'id': 1, 'qty': 1}] * 101):
            r = self.as_user(self.user).post('/api/orders/checkout/', {'items': items, 'shippingAddress': ADDRESS})
            self.assertError(r, 400)
        for address in (None, 'x', [], {}, {**ADDRESS, 'city': ''}, {**ADDRESS, 'city': '  '}, {**ADDRESS, 'city': 'x' * 201}, {**ADDRESS, 'city': None}):
            self.assertError(self.checkout(address=address), 400, 'shipping address')
        for body in ([], 'x', None):
            self.assertEqual(self.as_user(self.user).post('/api/orders/checkout/', body, format='json').status_code, 400)
        self.assertEqual(Order.objects.count(), 0)
        self.stripe.create.assert_not_called()

    def test_too_large(self):
        Product.objects.update(price='90000', countInStock=100)
        self.assertError(self.checkout(), 400, 'too large')

    def test_signed_in_only(self):
        self.assertEqual(self.client.post('/api/orders/checkout/', {}).status_code, 401)

    @override_settings(STRIPE_SECRET_KEY='')
    def test_not_configured(self):
        self.assertError(self.checkout(), 503, 'not configured')

    def test_nothing_is_kept_when_stripe_is_down(self):
        self.stripe.create.side_effect = stripe.APIConnectionError('down')
        with self.assertLogs('base.views.payment_views', 'ERROR'):
            self.assertError(self.checkout(), 502, 'unavailable')
        self.assertEqual((Order.objects.count(), OrderItem.objects.count(), ShippingAddress.objects.count()), (0, 0, 0))

    def test_starting_again_cancels_the_previous_attempt(self):
        self.checkout()
        self.stripe.create.return_value = intent(id='pi_2')
        self.checkout()
        self.stripe.cancel.assert_called_once_with('pi_1')
        self.assertEqual([o.stripePaymentIntent for o in Order.objects.all()], ['pi_2'])

    def test_starting_again_after_actually_paying_keeps_the_paid_order(self):
        self.checkout()
        order = Order.objects.get()
        self.stripe.cancel.side_effect = stripe.InvalidRequestError('already succeeded', None)
        self.stripe.retrieve.return_value = intent(order)
        self.stripe.create.return_value = intent(id='pi_2')
        self.checkout()
        order.refresh_from_db()
        self.assertTrue(order.isPaid)
        self.assertEqual(Order.objects.count(), 2)


class Paying(OrderTest):
    def setUp(self):
        super().setUp()
        self.user = self.make_user()
        self.product = self.make_product()
        self.order = self.make_order(self.user, self.product, qty=2, total='40.00')

    def pay(self, result, client=None):
        with mock.patch('base.views.payment_views.stripe.PaymentIntent.retrieve', return_value=result) as self.retrieve:
            return (client or self.as_user(self.user)).put(f'/api/orders/{self.order.pk}/pay/')

    def state(self):
        self.order.refresh_from_db()
        self.product.refresh_from_db()
        return self.order.isPaid, self.product.countInStock

    def test_paid_once_however_often_it_is_confirmed(self):
        for _ in range(3):
            r = self.pay(intent(self.order))
        self.assertEqual((r.status_code, r.json()['isPaid']), (200, True))
        self.assertEqual(self.state(), (True, 3))
        self.assertIsNotNone(self.order.paidAt)

    def test_anything_but_an_exact_verified_payment_is_ignored(self):
        for change in ({'status': 'processing'}, {'status': 'requires_payment_method'}, {'amount_received': 1},
                       {'currency': 'bdt'}, {'id': 'pi_other'}):
            self.pay(intent(self.order, **change))
            self.assertEqual(self.state(), (False, 5), change)

    def test_the_browser_cannot_claim_payment(self):
        client = self.as_user(self.user)
        with mock.patch('base.views.payment_views.stripe.PaymentIntent.retrieve', return_value=intent(self.order, status='canceled')):
            client.put(f'/api/orders/{self.order.pk}/pay/', {'isPaid': True, 'status': 'succeeded'})
        self.assertEqual(self.state(), (False, 5))

    def test_only_the_owner(self):
        r = self.pay(intent(self.order), self.as_user(self.make_user('o@shop.test')))
        self.assertError(r, 404)
        self.retrieve.assert_not_called()
        self.assertEqual(self.as_user(self.user).put('/api/orders/abc/pay/').status_code, 404)

    def test_sold_out_while_paying_is_refunded(self):
        Product.objects.update(countInStock=1)
        with mock.patch('base.views.payment_views.stripe.Refund.create') as refund:
            r = self.pay(intent(self.order))
            self.pay(intent(self.order))
        self.assertEqual(r.json()['paymentMethod'], 'Stripe (refunded)')
        self.assertEqual(self.state(), (False, 1))
        self.assertEqual({c.kwargs['idempotency_key'] for c in refund.call_args_list}, {'refund-pi_1'})

    def test_stripe_unreachable(self):
        with mock.patch('base.views.payment_views.stripe.PaymentIntent.retrieve', side_effect=stripe.APIConnectionError('x')), \
                self.assertLogs('base.views.payment_views', 'ERROR'):
            self.assertError(self.as_user(self.user).put(f'/api/orders/{self.order.pk}/pay/'), 502)

    # --- webhook ---
    def webhook(self, secret='whsec_x', kind='payment_intent.succeeded', **changes):
        data = vars(intent(self.order, **changes)) | {'object': 'payment_intent'}
        payload = json.dumps({'id': 'evt_1', 'object': 'event', 'type': kind, 'data': {'object': data}})
        stamp = int(time.time())
        sig = hmac.new(secret.encode(), f'{stamp}.{payload}'.encode(), hashlib.sha256).hexdigest()
        return self.client.post('/api/orders/stripe-webhook/', payload, content_type='application/json',
                                headers={'Stripe-Signature': f't={stamp},v1={sig}'})

    def test_webhook_marks_paid(self):
        self.assertEqual(self.webhook().status_code, 200)
        self.assertEqual(self.webhook().status_code, 200)
        self.assertEqual(self.state(), (True, 3))

    def test_webhook_needs_a_real_signature(self):
        self.assertError(self.webhook(secret='whsec_guess'), 400, 'signature')
        r = self.client.post('/api/orders/stripe-webhook/', {'type': 'payment_intent.succeeded'})
        self.assertError(r, 400, 'signature')
        self.assertEqual(self.state(), (False, 5))

    def test_webhook_checks_the_amount_too(self):
        with self.assertLogs('base.views.payment_views', 'ERROR'):
            self.webhook(amount_received=1)
        self.assertEqual(self.state(), (False, 5))

    def test_webhook_ignores_other_events_and_unknown_payments(self):
        self.assertEqual(self.webhook(kind='charge.updated').status_code, 200)
        self.assertEqual(self.webhook(id='pi_unknown').status_code, 200)
        self.assertEqual(self.state(), (False, 5))

    @override_settings(STRIPE_WEBHOOK_SECRET='')
    def test_webhook_closed_until_configured(self):
        self.assertEqual(self.webhook().status_code, 503)
