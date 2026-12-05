from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from base.models import Order
from base.serializers import OrderSerializer
from base.two_factor import IsAdmin, is_verified_admin


class MyOrdersView(generics.ListAPIView):
    serializer_class = OrderSerializer

    def get_queryset(self):
        # Checkouts that were started but never paid are not orders yet.
        orders = Order.objects.filter(user=self.request.user).exclude(isPaid=False, paymentMethod='Stripe')
        return OrderSerializer.with_related(orders).order_by('-createdAt', '-_id')


class OrderListView(generics.ListAPIView):
    permission_classes = [IsAdmin]
    serializer_class = OrderSerializer
    queryset = OrderSerializer.with_related(Order.objects.order_by('-createdAt', '-_id'))


class OrderDetailView(APIView):
    def get(self, request, pk):
        order = OrderSerializer.with_related(Order.objects.filter(pk=pk)).first()
        # Someone else's order looks exactly like one that doesn't exist.
        if order is None or (order.user_id != request.user.pk and not is_verified_admin(request)):
            raise NotFound('Order does not exist')
        return Response(OrderSerializer(order).data)


class OrderDeliverView(APIView):
    permission_classes = [IsAdmin]

    def put(self, request, pk):
        order = get_object_or_404(Order, pk=pk)
        if not order.isPaid:
            raise ValidationError('This order has not been paid.')
        Order.objects.filter(pk=pk, isDelivered=False).update(isDelivered=True, deliveredAt=timezone.now())
        return Response('Order was delivered')
