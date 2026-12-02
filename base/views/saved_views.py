"""Save for later: products a signed-in customer has put aside, newest first."""
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from base.models import Product, SavedItem
from base.serializers import SavedItemSerializer, SaveForLaterSerializer

MAX_SAVED = 100


class SavedListView(APIView):
    throttle_scope = 'saved'

    def get(self, request):
        items = SavedItem.objects.filter(user=request.user).select_related('product').order_by('-savedAt', '-pk')
        return Response(SavedItemSerializer(items, many=True).data)

    def post(self, request):
        serializer = SaveForLaterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        product = get_object_or_404(Product, pk=serializer.validated_data['productId'])
        mine = SavedItem.objects.filter(user=request.user)
        if not mine.filter(product=product).exists() and mine.count() >= MAX_SAVED:
            raise ValidationError(f'You can keep up to {MAX_SAVED} items saved. Remove some to make room.')
        # Saving something twice keeps one copy (two taps at once included: the database allows only one).
        item, created = SavedItem.objects.get_or_create(user=request.user, product=product)
        return Response(SavedItemSerializer(item).data, status=201 if created else 200)


class SavedItemView(APIView):
    throttle_scope = 'saved'

    def delete(self, request, pk):
        SavedItem.objects.filter(user=request.user, product_id=pk).delete()
        return Response(status=204)
