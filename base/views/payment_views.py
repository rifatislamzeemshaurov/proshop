import logging
from decimal import Decimal

import stripe
from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from base.models import Order, OrderItem, Product, ShippingAddress
from base.serializers import MAX_ORDER_TOTAL, CheckoutSerializer, OrderSerializer

logger = logging.getLogger(__name__)
stripe.api_key = settings.STRIPE_SECRET_KEY
# The library waits 80 seconds by default, long enough to tie up every worker.
stripe.default_http_client = stripe.RequestsClient(timeout=15)

STRIPE = 'Stripe'
REFUNDED = 'Stripe (refunded)'
FREE_SHIPPING_OVER = Decimal('50')
SHIPPING_FEE = Decimal('10')
CURRENCY = 'usd'


class OutOfStock(Exception):
    pass


def error(detail, status):
    return Response({'detail': detail}, status=status)


def cents(amount):
    return int((Decimal(amount) * 100).quantize(Decimal('1')))


def order_data(pk):
    return OrderSerializer(OrderSerializer.with_related(Order.objects.filter(pk=pk)).get()).data


def refund(order):
    try:
        stripe.Refund.create(payment_intent=order.stripePaymentIntent,
                             idempotency_key=f'refund-{order.stripePaymentIntent}')
    except stripe.InvalidRequestError as e:
        if e.code != 'charge_already_refunded':
            raise


def finalize(order, intent):
    """Mark an order paid from a Stripe-verified intent. Safe to call repeatedly."""
    if intent.status != 'succeeded':
        return
    if (intent.id != order.stripePaymentIntent or intent.currency != CURRENCY
            or intent.amount_received != cents(order.totalPrice)):
        logger.error('Payment %s does not match order %s', intent.id, order.pk)
        return
    try:
        with transaction.atomic():
            claimed = Order.objects.filter(
                pk=order.pk, isPaid=False, paymentMethod=STRIPE,
            ).update(isPaid=True, paidAt=timezone.now())
            if claimed:
                # A fixed order, so two payments for the same items can't deadlock.
                for item in order.orderitem_set.order_by('product_id'):
                    if not Product.objects.filter(pk=item.product_id, countInStock__gte=item.qty).update(
                            countInStock=F('countInStock') - item.qty):
                        raise OutOfStock
    except OutOfStock:
        # Someone else bought the last unit while this payment was in progress.
        Order.objects.filter(pk=order.pk, isPaid=False).update(paymentMethod=REFUNDED)
    order.refresh_from_db()
    if order.paymentMethod == REFUNDED:
        refund(order)


def drop_pending(user):
    """Cancel this customer's abandoned payments so they can never be charged later."""
    for order in Order.objects.filter(user=user, isPaid=False, paymentMethod=STRIPE,
                                      stripePaymentIntent__isnull=False):
        try:
            stripe.PaymentIntent.cancel(order.stripePaymentIntent)
        except stripe.InvalidRequestError:
            intent = stripe.PaymentIntent.retrieve(order.stripePaymentIntent)
            if intent.status == 'succeeded':
                finalize(order, intent)
            if intent.status != 'canceled':
                continue
        order.delete()


class CheckoutView(APIView):
    """Create an unpaid order + PaymentIntent. Prices always come from the database."""
    throttle_scope = 'checkout'

    def post(self, request):
        if not settings.STRIPE_SECRET_KEY:
            return error('Payments are not configured.', 503)
        serializer = CheckoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        address = serializer.validated_data['shippingAddress']
        quantities = serializer.validated_data['items']

        products = Product.objects.in_bulk(list(quantities))
        for pid, qty in quantities.items():
            product = products.get(pid)
            if product is None:
                raise ValidationError('An item in your bag is no longer available.')
            stock = product.countInStock
            if stock <= 0:
                raise ValidationError(f'{product.name} is sold out. Please remove it from your bag.')
            if qty > stock:
                raise ValidationError(f'Only {stock} of {product.name} left in stock. Please lower the quantity.')

        subtotal = sum(products[pid].price * qty for pid, qty in quantities.items())
        shipping = Decimal('0') if subtotal >= FREE_SHIPPING_OVER else SHIPPING_FEE
        total = subtotal + shipping
        if total > MAX_ORDER_TOTAL:
            raise ValidationError('This order is too large for online checkout.')

        order = None
        try:
            drop_pending(request.user)
            with transaction.atomic():
                order = Order.objects.create(user=request.user, paymentMethod=STRIPE, taxPrice=0,
                                             shippingPrice=shipping, totalPrice=total)
                ShippingAddress.objects.create(order=order, shippingPrice=shipping, **address)
                OrderItem.objects.bulk_create([
                    OrderItem(product=p, order=order, name=p.name, qty=quantities[p.pk], price=p.price,
                              image=p.image.url if p.image else '')
                    for p in products.values()
                ])
            intent = stripe.PaymentIntent.create(
                amount=cents(total), currency=CURRENCY,
                automatic_payment_methods={'enabled': True, 'allow_redirects': 'never'},
                description=f'ProShop order #{order.pk}',
                metadata={'order_id': str(order.pk)},
            )
            order.stripePaymentIntent = intent.id
            order.save(update_fields=['stripePaymentIntent'])
        except stripe.StripeError:
            logger.exception('Stripe checkout failed')
            if order:
                order.delete()
            return error('The payment service is unavailable. Please try again.', 502)

        return Response({'clientSecret': intent.client_secret, 'order': order_data(order.pk)})


class ConfirmPaymentView(APIView):
    """Ask Stripe whether the order was paid; the browser's word is never trusted."""
    throttle_scope = 'pay'

    def put(self, request, pk):
        order = Order.objects.filter(pk=pk, user=request.user).first()
        if order is None:
            raise NotFound('Order does not exist.')
        if not order.stripePaymentIntent:
            raise ValidationError('This order has no Stripe payment.')
        try:
            if not order.isPaid:
                finalize(order, stripe.PaymentIntent.retrieve(order.stripePaymentIntent))
        except stripe.StripeError:
            logger.exception('Stripe confirmation failed')
            return error('Could not verify the payment yet. Please try again.', 502)
        return Response(order_data(order.pk))


class StripeWebhookView(APIView):
    """Records payments even if the customer closes the tab. Needs STRIPE_WEBHOOK_SECRET."""
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        if not settings.STRIPE_WEBHOOK_SECRET:
            return error('Webhook not configured.', 503)
        try:
            event = stripe.Webhook.construct_event(
                request.body, request.headers.get('Stripe-Signature', ''), settings.STRIPE_WEBHOOK_SECRET)
        except (ValueError, stripe.SignatureVerificationError) as exc:
            raise ValidationError('Invalid signature.') from exc
        if event.type == 'payment_intent.succeeded':
            intent = event.data.object
            order = Order.objects.filter(stripePaymentIntent=intent.id).first()
            if order:
                finalize(order, intent)
        return Response({'received': True})
