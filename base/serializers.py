from decimal import Decimal

from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import Order, OrderItem, Product, Review, SavedItem, ShippingAddress

MAX_ORDER_TOTAL = Decimal('99999.99')


# --- Shared fields -----------------------------------------------------------

class EmailField(serializers.EmailField):
    """Stored and compared in lower case; 150 is the username column's limit."""

    def __init__(self, **kwargs):
        kwargs.setdefault('max_length', 150)
        kwargs.setdefault('error_messages', {
            'invalid': 'Enter a valid email address.',
            'blank': 'Enter a valid email address.',
            'required': 'Enter a valid email address.',
            'max_length': 'That email address is too long.',
        })
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        return super().to_internal_value(data).lower()


class PasswordField(serializers.CharField):
    def __init__(self, **kwargs):
        kwargs.setdefault('max_length', 128)  # nobody needs to make us hash megabytes
        super().__init__(trim_whitespace=False, write_only=True, **kwargs)


class NameField(serializers.CharField):
    def __init__(self, **kwargs):
        message = 'Enter a name of 150 characters or fewer.'
        super().__init__(max_length=150, error_messages={
            'max_length': message, 'blank': message, 'required': message, 'invalid': message}, **kwargs)


class ImageURLField(serializers.ImageField):
    """Always a relative URL (/images/...), so it works on any domain."""

    def to_representation(self, value):
        return value.url if value else None


def check_password_strength(password, **user_fields):
    try:
        validate_password(password, user=User(**user_fields))
    except DjangoValidationError as exc:
        raise serializers.ValidationError({'password': exc.messages}) from exc


# --- Users -------------------------------------------------------------------

class UserSerializer(serializers.ModelSerializer):
    _id = serializers.IntegerField(source='id', read_only=True)
    name = serializers.SerializerMethodField()
    isAdmin = serializers.BooleanField(source='is_staff', read_only=True)

    class Meta:
        model = User
        fields = ['id', '_id', 'username', 'email', 'name', 'isAdmin']

    def get_name(self, obj):
        return obj.first_name or obj.email


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=254)
    password = PasswordField()


class RegisterSerializer(serializers.Serializer):
    name = NameField()
    email = EmailField()
    password = PasswordField()

    def validate(self, data):
        check_password_strength(
            data['password'], username=data['email'], email=data['email'], first_name=data['name'])
        return data


class ProfileSerializer(serializers.Serializer):
    name = NameField()
    email = EmailField()
    password = PasswordField(required=False, allow_blank=True, default='')
    currentPassword = PasswordField(required=False, allow_blank=True, default='')

    def validate(self, data):
        user = self.context['request'].user
        changing_email = data['email'] != user.email.lower()
        if (changing_email or data['password']) and not user.check_password(data['currentPassword']):
            raise serializers.ValidationError('Enter your current password to change your email or password.')
        if data['password']:
            check_password_strength(
                data['password'], username=user.username, email=user.email, first_name=data['name'])
        data['changing_email'] = changing_email
        return data


class EmailOnlySerializer(serializers.Serializer):
    email = EmailField()


class LinkSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=600)


class NewPasswordSerializer(LinkSerializer):
    password = PasswordField()


class AdminUserSerializer(serializers.Serializer):
    name = NameField()
    email = EmailField()
    isAdmin = serializers.BooleanField()

    def validate_email(self, email):
        others = User.objects.filter(username__iexact=email) | User.objects.filter(email__iexact=email)
        if others.exclude(pk=self.instance.pk).exists():
            raise serializers.ValidationError('Another account already uses this email.')
        return email


# --- Products ----------------------------------------------------------------

class ProductSerializer(serializers.ModelSerializer):
    image = ImageURLField(read_only=True)

    class Meta:
        model = Product
        fields = ['_id', 'name', 'image', 'brand', 'category', 'description',
                  'rating', 'numReviews', 'price', 'countInStock', 'createdAt']


class ReviewSerializer(serializers.ModelSerializer):
    class Meta:
        model = Review
        fields = ['_id', 'name', 'rating', 'title', 'comment', 'verified', 'helpful', 'createdAt']


class SavedItemSerializer(serializers.ModelSerializer):
    product = ProductSerializer(read_only=True)

    class Meta:
        model = SavedItem
        fields = ['product', 'savedAt']


class SaveForLaterSerializer(serializers.Serializer):
    productId = serializers.IntegerField(
        min_value=1, max_value=2_147_483_647,
        error_messages=dict.fromkeys(
            ['required', 'null', 'invalid', 'min_value', 'max_value', 'max_string_length'], 'Choose a product to save.'))


def _required_text(label):
    message = f'{label} is required (200 characters at most).'
    return serializers.CharField(max_length=200, error_messages={
        'required': message, 'blank': message, 'null': message, 'max_length': message, 'invalid': message})


class ProductWriteSerializer(serializers.ModelSerializer):
    name = _required_text('Name')
    brand = _required_text('Brand')
    category = _required_text('Category')
    description = serializers.CharField(max_length=10000, allow_blank=True, required=False, default='')
    price = serializers.DecimalField(
        max_digits=7, decimal_places=2, min_value=Decimal('0.50'), max_value=MAX_ORDER_TOTAL,
        error_messages=dict.fromkeys(
            ['required', 'null', 'invalid', 'min_value', 'max_value', 'max_digits', 'max_decimal_places',
             'max_whole_digits', 'max_string_length'], 'Price must be between 0.50 and 99999.99.'))
    countInStock = serializers.IntegerField(
        min_value=0, max_value=1_000_000,
        error_messages=dict.fromkeys(
            ['required', 'null', 'invalid', 'min_value', 'max_value', 'max_string_length'],
            'Stock must be a whole number, 0 or more.'))

    class Meta:
        model = Product
        fields = ['name', 'brand', 'category', 'description', 'price', 'countInStock']


class ReviewWriteSerializer(serializers.ModelSerializer):
    rating = serializers.IntegerField(
        min_value=1, max_value=5,
        error_messages=dict.fromkeys(
            ['required', 'null', 'invalid', 'min_value', 'max_value'], 'Please select a rating'))
    title = serializers.CharField(max_length=120, allow_blank=True, required=False, default='')
    comment = serializers.CharField(max_length=2000, error_messages={
        'blank': 'Please write a comment.', 'required': 'Please write a comment.',
        'max_length': 'Please keep your comment under 2000 characters.'})

    class Meta:
        model = Review
        fields = ['rating', 'title', 'comment']


# --- Orders ------------------------------------------------------------------

class ShippingAddressSerializer(serializers.ModelSerializer):
    class Meta:
        model = ShippingAddress
        fields = ['address', 'city', 'postalCode', 'country', 'shippingPrice']


class OrderItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItem
        fields = ['_id', 'product', 'name', 'qty', 'price', 'image']


class OrderSerializer(serializers.ModelSerializer):
    orderItems = OrderItemSerializer(source='orderitem_set', many=True, read_only=True)
    shippingAddress = serializers.SerializerMethodField()
    user = UserSerializer(read_only=True)

    class Meta:
        model = Order
        fields = ['_id', 'user', 'orderItems', 'shippingAddress', 'paymentMethod', 'taxPrice',
                  'shippingPrice', 'totalPrice', 'isPaid', 'paidAt', 'isDelivered', 'deliveredAt', 'createdAt']

    def get_shippingAddress(self, order):
        address = getattr(order, 'shippingaddress', None)
        return ShippingAddressSerializer(address).data if address else False

    @staticmethod
    def with_related(queryset):
        """Everything this serializer reads, in a fixed number of queries."""
        return queryset.select_related('user', 'shippingaddress').prefetch_related('orderitem_set')


_ADDRESS_ERROR = 'Please complete the shipping address.'
_ITEM_ERROR = 'Your bag contains an invalid item.'


class CheckoutAddressSerializer(serializers.Serializer):
    def get_fields(self):
        errors = dict.fromkeys(['required', 'null', 'blank', 'invalid', 'max_length'], _ADDRESS_ERROR)
        return {name: serializers.CharField(max_length=200, error_messages=errors)
                for name in ('address', 'city', 'postalCode', 'country')}


class CheckoutItemSerializer(serializers.Serializer):
    def get_fields(self):
        errors = dict.fromkeys(
            ['required', 'null', 'invalid', 'min_value', 'max_value', 'max_string_length'], _ITEM_ERROR)
        return {
            'id': serializers.IntegerField(min_value=1, max_value=2**31 - 1, error_messages=errors),
            'qty': serializers.IntegerField(min_value=1, max_value=10_000, error_messages=errors),
        }


class CheckoutSerializer(serializers.Serializer):
    shippingAddress = CheckoutAddressSerializer(error_messages={
        'required': 'Please enter a shipping address.', 'null': 'Please enter a shipping address.',
        'invalid': 'Please enter a shipping address.'})
    items = CheckoutItemSerializer(many=True, allow_empty=False, max_length=100, error_messages={
        'required': 'Your bag is empty.', 'null': 'Your bag is empty.', 'empty': 'Your bag is empty.',
        'not_a_list': _ITEM_ERROR, 'max_length': 'Your bag has too many different items.'})

    def validate_items(self, items):
        quantities = {}
        for item in items:
            quantities[item['id']] = quantities.get(item['id'], 0) + item['qty']
        return quantities
