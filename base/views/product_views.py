from django.db import IntegrityError, transaction
from django.db.models import Avg, Count
from django.shortcuts import get_object_or_404
from rest_framework import generics
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import BasePagination
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from base.images import MAX_BYTES, BadImage, optimize
from base.models import Order, Product
from base.serializers import ProductSerializer, ProductWriteSerializer, ReviewSerializer, ReviewWriteSerializer
from base.two_factor import IsAdmin

NEWEST = ('-createdAt', '-_id')
REVIEWS_PER_PAGE = 4
# What the CDN may do with a visitor's copy of public catalog data.
PUBLIC_CACHE = 'public, max-age=0, s-maxage=30, stale-while-revalidate=300'


class CatalogPagination(BasePagination):
    """{products, page, pages}, eight per page. Out-of-range pages are clamped."""
    page_size = 8

    def paginate_queryset(self, queryset, request, view=None):
        total = queryset.count()
        self.pages = max(1, -(-total // self.page_size))
        try:
            page = int(request.query_params.get('page') or 1)
        except ValueError:
            page = 1
        self.page = min(max(page, 1), self.pages)
        start = (self.page - 1) * self.page_size
        return list(queryset[start:start + self.page_size]) if total else []

    def get_paginated_response(self, data):
        return Response({'products': data, 'page': self.page, 'pages': self.pages})


class CatalogMixin:
    """Public catalog reads.

    Visitors get an answer the CDN may keep for a few seconds. Anyone sending a
    token (an admin checking an edit, say) always gets fresh data.
    """
    permission_classes = [AllowAny]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if response.status_code == 200 and not request.headers.get('Authorization'):
            response['Cache-Control'] = PUBLIC_CACHE
        return response


class ProductListView(CatalogMixin, generics.ListAPIView):
    serializer_class = ProductSerializer
    pagination_class = CatalogPagination

    def get_queryset(self):
        products = Product.objects.order_by(*NEWEST)
        keyword = self.request.query_params.get('keyword', '').strip()[:100]
        if keyword:
            products = products.filter(name__icontains=keyword)
        # 'All' or empty means no filter.
        category = self.request.query_params.get('category', '').strip()[:200]
        if category and category.lower() != 'all':
            products = products.filter(category__iexact=category)
        return products


class AllProductsView(CatalogMixin, generics.ListAPIView):
    """Whole catalog in one call, used by the storefront and the admin dashboard."""
    serializer_class = ProductSerializer
    queryset = Product.objects.order_by(*NEWEST)


class TopProductsView(CatalogMixin, generics.ListAPIView):
    serializer_class = ProductSerializer

    def get_queryset(self):
        return Product.objects.filter(rating__gte=4).order_by('-rating', '-_id')[:5]


class CategoryListView(CatalogMixin, APIView):
    def get(self, request):
        names = Product.objects.exclude(category='').values_list('category', flat=True).distinct()
        return Response(sorted(names))


class ProductDetailView(CatalogMixin, generics.RetrieveAPIView):
    """The product alone: its reviews come a page at a time from ProductReviewsView."""
    serializer_class = ProductSerializer
    queryset = Product.objects.all()


class ProductCreateView(APIView):
    permission_classes = [IsAdmin]

    def post(self, request):
        serializer = ProductWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        product = serializer.save(user=request.user)
        return Response(ProductSerializer(product).data)


class ProductUpdateView(APIView):
    permission_classes = [IsAdmin]

    def put(self, request, pk):
        product = get_object_or_404(Product, pk=pk)
        serializer = ProductWriteSerializer(product, data=request.data)
        serializer.is_valid(raise_exception=True)
        for field, value in serializer.validated_data.items():
            setattr(product, field, value)
        # Only these columns: a sale happening right now must not lose its review totals.
        product.save(update_fields=list(serializer.validated_data))
        return Response(ProductSerializer(product).data)


class ProductDeleteView(APIView):
    permission_classes = [IsAdmin]

    def delete(self, request, pk):
        get_object_or_404(Product, pk=pk).delete()
        return Response('Product deleted')


class ImageUploadView(APIView):
    permission_classes = [IsAdmin]
    parser_classes = [MultiPartParser]
    throttle_scope = 'upload'

    def post(self, request):
        try:
            length = int(request.headers.get('Content-Length') or 0)
        except ValueError:
            length = 0
        if length > MAX_BYTES + 64 * 1024:  # refuse before reading the body
            raise ValidationError('Choose an image of 5 MB or less.')
        product_id = str(request.data.get('product_id', ''))
        product = get_object_or_404(Product, pk=int(product_id) if product_id.isdecimal() else 0)
        image = request.FILES.get('image')
        if image is None or image.size > MAX_BYTES:
            raise ValidationError('Choose an image of 5 MB or less.')
        try:
            product.image = optimize(image)
        except BadImage as exc:
            raise ValidationError(str(exc)) from exc
        product.save(update_fields=['image'])
        return Response(ProductSerializer(product).data)


class ProductReviewsView(APIView):
    """GET (anyone): one page of a product's reviews, newest first, with the rating summary.
    POST (signed in): add your own review."""
    throttle_scope = 'review'

    def get_permissions(self):
        return [AllowAny()] if self.request.method in ('GET', 'HEAD') else super().get_permissions()

    def get_throttles(self):
        return [] if self.request.method in ('GET', 'HEAD') else super().get_throttles()

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if request.method == 'GET' and response.status_code == 200 and not request.headers.get('Authorization'):
            response['Cache-Control'] = PUBLIC_CACHE
        return response

    def get(self, request, pk):
        product = get_object_or_404(Product, pk=pk)
        ratings = dict.fromkeys(range(5, 0, -1), 0)
        for rating, n in product.review_set.order_by().values_list('rating').annotate(n=Count('pk')):
            ratings[rating] = n
        count = sum(ratings.values())
        try:
            page = max(1, int(request.query_params.get('page') or 1))
        except ValueError:
            page = 1
        start = (page - 1) * REVIEWS_PER_PAGE
        reviews = product.review_set.order_by(*NEWEST)[start:start + REVIEWS_PER_PAGE] if start < count else []
        return Response({
            'reviews': ReviewSerializer(reviews, many=True).data,
            'page': page,
            'pages': max(1, -(-count // REVIEWS_PER_PAGE)),
            'count': count,
            'average': round(sum(r * n for r, n in ratings.items()) / count, 2) if count else 0,
            'ratings': {str(r): n for r, n in ratings.items()},
        })

    def post(self, request, pk):
        product = get_object_or_404(Product, pk=pk)
        serializer = ReviewWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        if product.review_set.filter(user=user).exists():
            raise ValidationError('Product already reviewed')
        try:
            with transaction.atomic():
                serializer.save(
                    product=product, user=user, name=user.first_name,
                    verified=Order.objects.filter(user=user, isPaid=True, orderitem__product=product).exists())
                # Lock the row so two reviews landing together can't miscount.
                product = Product.objects.select_for_update().get(pk=pk)
                totals = product.review_set.aggregate(rating=Avg('rating'), count=Count('pk'))
                product.rating, product.numReviews = round(totals['rating'], 2), totals['count']
                product.save(update_fields=['rating', 'numReviews'])
        except IntegrityError as exc:
            raise ValidationError('Product already reviewed') from exc
        return Response('Review Added')
