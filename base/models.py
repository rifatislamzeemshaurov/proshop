from decimal import Decimal

from django.contrib.auth.models import User
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models.functions import Upper


class Product(models.Model):
    _id = models.AutoField(primary_key=True, editable=False)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    name = models.CharField(max_length=200)
    image = models.ImageField(blank=True, default='placeholder.png')
    brand = models.CharField(max_length=200, blank=True, default='')
    category = models.CharField(max_length=200, blank=True, default='')
    description = models.TextField(blank=True, default='')
    rating = models.DecimalField(max_digits=7, decimal_places=2, default=0)
    numReviews = models.PositiveIntegerField(default=0)
    price = models.DecimalField(
        max_digits=7, decimal_places=2, validators=[MinValueValidator(Decimal('0.50'))])
    countInStock = models.PositiveIntegerField(default=0)
    createdAt = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=['-createdAt', '-_id'], name='product_newest'),
            models.Index(fields=['-rating'], name='product_top_rated'),
            models.Index(Upper('category'), name='product_category_ci'),
        ]
        constraints = [
            models.CheckConstraint(condition=models.Q(price__gte=0), name='product_price_not_negative'),
            models.CheckConstraint(condition=models.Q(rating__gte=0, rating__lte=5), name='product_rating_0_to_5'),
        ]

    def __str__(self):
        return self.name


class Review(models.Model):
    _id = models.AutoField(primary_key=True, editable=False)
    product = models.ForeignKey(Product, on_delete=models.CASCADE)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    name = models.CharField(max_length=200, blank=True, default='')
    rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    title = models.CharField(max_length=120, blank=True, default='')
    comment = models.TextField(blank=True, default='')
    verified = models.BooleanField(default=False)
    helpful = models.PositiveIntegerField(default=0)
    createdAt = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['product', 'user'], name='one_review_per_customer'),
            models.CheckConstraint(condition=models.Q(rating__gte=1, rating__lte=5), name='review_rating_1_to_5'),
        ]

    def __str__(self):
        return f'{self.rating}/5 {self.name}'


class SavedItem(models.Model):
    """A product a customer has put aside to buy later."""
    # No index of its own: both indexes below start with it.
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='saved_items', db_index=False)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='+')
    savedAt = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'product'], name='save_product_once')]
        indexes = [models.Index(fields=['user', '-savedAt'], name='saved_newest')]

    def __str__(self):
        return f'{self.user} saved {self.product}'


class Order(models.Model):
    _id = models.AutoField(primary_key=True, editable=False)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    paymentMethod = models.CharField(max_length=200, blank=True, default='')
    taxPrice = models.DecimalField(max_digits=7, decimal_places=2, default=0)
    shippingPrice = models.DecimalField(max_digits=7, decimal_places=2, default=0)
    totalPrice = models.DecimalField(max_digits=7, decimal_places=2, default=0)
    stripePaymentIntent = models.CharField(max_length=255, null=True, blank=True, unique=True)
    isPaid = models.BooleanField(default=False)
    paidAt = models.DateTimeField(null=True, blank=True)
    isDelivered = models.BooleanField(default=False)
    deliveredAt = models.DateTimeField(null=True, blank=True)
    createdAt = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=['-createdAt', '-_id'], name='order_newest'),
            models.Index(fields=['user', '-createdAt'], name='order_by_customer'),
        ]

    def __str__(self):
        return f'#{self._id}'


class OrderItem(models.Model):
    _id = models.AutoField(primary_key=True, editable=False)
    product = models.ForeignKey(Product, on_delete=models.SET_NULL, null=True, blank=True)
    order = models.ForeignKey(Order, on_delete=models.CASCADE)
    name = models.CharField(max_length=200, blank=True, default='')
    qty = models.PositiveIntegerField(default=1)
    price = models.DecimalField(max_digits=7, decimal_places=2, default=0)
    image = models.CharField(max_length=200, blank=True, default='')

    def __str__(self):
        return self.name


class ShippingAddress(models.Model):
    _id = models.AutoField(primary_key=True, editable=False)
    order = models.OneToOneField(Order, on_delete=models.CASCADE)
    address = models.CharField(max_length=200, blank=True, default='')
    city = models.CharField(max_length=200, blank=True, default='')
    postalCode = models.CharField(max_length=200, blank=True, default='')
    country = models.CharField(max_length=200, blank=True, default='')
    shippingPrice = models.DecimalField(max_digits=7, decimal_places=2, default=0)

    class Meta:
        verbose_name_plural = 'shipping addresses'

    def __str__(self):
        return self.address


class PendingActivation(models.Model):
    """A new account waiting for its emailed link to be opened.

    Kept apart from User.is_active so that an account an admin has switched off
    can never be switched back on through the activation flow.
    """
    user = models.OneToOneField(User, on_delete=models.CASCADE, primary_key=True, related_name='pending_activation')
    createdAt = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.user.email


class TwoFactor(models.Model):
    """An admin's authenticator app (base/two_factor.py)."""
    user = models.OneToOneField(User, on_delete=models.CASCADE, primary_key=True, related_name='two_factor')
    secret = models.CharField(max_length=64)
    confirmed = models.BooleanField(default=False)  # becomes true once a code from the app has been typed
    lastStep = models.BigIntegerField(default=0)    # the last code used, so none works twice
    recoveryCodes = models.JSONField(default=list, blank=True)  # hashes of the unused ones
    createdAt = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = 'two-step sign-in'
        verbose_name_plural = 'two-step sign-in'

    def __str__(self):
        return self.user.email


class RevokedToken(models.Model):
    """Refresh tokens that were signed out before they expired."""
    jti = models.CharField(max_length=64, primary_key=True)
    expiresAt = models.DateTimeField(db_index=True)

    def __str__(self):
        return self.jti
