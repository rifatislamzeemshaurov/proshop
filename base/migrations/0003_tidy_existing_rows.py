from django.db import migrations
from django.db.models import Q


def tidy(apps, schema_editor):
    """Make old rows fit the stricter columns that the next migration creates."""
    Product, Review, Order, OrderItem, ShippingAddress = (
        apps.get_model('base', m) for m in ('Product', 'Review', 'Order', 'OrderItem', 'ShippingAddress'))

    def fill(model, value, *fields):
        for field in fields:
            model.objects.filter(**{f'{field}__isnull': True}).update(**{field: value})

    # A product without a price could never be bought; keep it that way.
    Product.objects.filter(price__isnull=True).update(price=0, countInStock=0)
    fill(Product, '', 'name', 'brand', 'category', 'description')
    fill(Product, 0, 'rating', 'numReviews', 'countInStock')
    Product.objects.filter(Q(image__isnull=True) | Q(image='')).update(image='placeholder.png')
    Product.objects.filter(price__lt=0).update(price=0)
    Product.objects.filter(countInStock__lt=0).update(countInStock=0)
    Product.objects.filter(numReviews__lt=0).update(numReviews=0)
    Product.objects.filter(rating__lt=0).update(rating=0)
    Product.objects.filter(rating__gt=5).update(rating=5)
    for p in Product.objects.all():
        clean = {'name': p.name.strip(), 'brand': p.brand.strip(), 'category': p.category.strip(),
                 'image': p.image.name.lstrip('/')}
        Product.objects.filter(pk=p.pk).update(**clean)

    # Rows whose parent is gone are unreachable.
    Review.objects.filter(product__isnull=True).delete()
    OrderItem.objects.filter(order__isnull=True).delete()
    ShippingAddress.objects.filter(order__isnull=True).delete()

    fill(Review, '', 'name', 'comment')
    Review.objects.filter(Q(rating__isnull=True) | Q(rating__lt=1)).update(rating=1)
    Review.objects.filter(rating__gt=5).update(rating=5)
    seen = set()
    for review in Review.objects.filter(user__isnull=False).order_by('-createdAt', '-pk'):
        key = (review.product_id, review.user_id)
        if key in seen:
            review.delete()
        seen.add(key)

    fill(Order, '', 'paymentMethod')
    fill(Order, 0, 'taxPrice', 'shippingPrice', 'totalPrice')
    fill(OrderItem, '', 'name', 'image')
    fill(OrderItem, 0, 'price')
    OrderItem.objects.filter(Q(qty__isnull=True) | Q(qty__lt=1)).update(qty=1)
    fill(ShippingAddress, '', 'address', 'city', 'postalCode', 'country')
    fill(ShippingAddress, 0, 'shippingPrice')


class Migration(migrations.Migration):

    dependencies = [('base', '0002_order_stripe_payment_intent')]

    operations = [migrations.RunPython(tidy, migrations.RunPython.noop)]
