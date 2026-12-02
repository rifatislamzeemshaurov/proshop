from django.contrib import admin

from .models import Order, OrderItem, Product, Review, SavedItem, ShippingAddress

# Autocomplete everywhere: the default dropdowns load every product, order and
# user into the page.


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ['name', 'brand', 'category', 'price', 'countInStock', 'rating']
    list_filter = ['category']
    search_fields = ['name', 'brand']
    autocomplete_fields = ['user']


@admin.register(Review)
class ReviewAdmin(admin.ModelAdmin):
    list_display = ['product', 'name', 'rating', 'verified', 'createdAt']
    list_select_related = ['product']
    search_fields = ['name', 'product__name']
    autocomplete_fields = ['product', 'user']


@admin.register(SavedItem)
class SavedItemAdmin(admin.ModelAdmin):
    list_display = ['user', 'product', 'savedAt']
    list_select_related = ['user', 'product']
    search_fields = ['user__email', 'product__name']
    autocomplete_fields = ['user', 'product']


class OrderItemInline(admin.TabularInline):
    model = OrderItem
    extra = 0
    autocomplete_fields = ['product']


class ShippingAddressInline(admin.StackedInline):
    model = ShippingAddress
    extra = 0


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ['_id', 'user', 'totalPrice', 'paymentMethod', 'isPaid', 'isDelivered', 'createdAt']
    list_filter = ['isPaid', 'isDelivered']
    list_select_related = ['user']
    search_fields = ['=_id', 'user__email', 'stripePaymentIntent']
    autocomplete_fields = ['user']
    inlines = [OrderItemInline, ShippingAddressInline]


@admin.register(OrderItem)
class OrderItemAdmin(admin.ModelAdmin):
    list_display = ['name', 'order', 'qty', 'price']
    list_select_related = ['order']
    search_fields = ['name']
    autocomplete_fields = ['order', 'product']


@admin.register(ShippingAddress)
class ShippingAddressAdmin(admin.ModelAdmin):
    list_display = ['address', 'city', 'country', 'order']
    list_select_related = ['order']
    search_fields = ['address', 'city', 'postalCode']
    autocomplete_fields = ['order']
