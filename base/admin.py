from django import forms
from django.contrib import admin
from django.contrib.admin.forms import AdminAuthenticationForm
from django.core.exceptions import ValidationError

from .models import Order, OrderItem, Product, Review, SavedItem, ShippingAddress, TwoFactor
from .two_factor import check_code, enrolled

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


# --- Two-step sign-in -------------------------------------------------------------

class TwoFactorLoginForm(AdminAuthenticationForm):
    """Django's admin login, plus the code from the admin's authenticator app."""
    code = forms.CharField(
        label='Authenticator code', required=False, max_length=20,
        widget=forms.TextInput(attrs={'autocomplete': 'one-time-code', 'inputmode': 'numeric'}))

    def confirm_login_allowed(self, user):
        super().confirm_login_allowed(user)  # active staff only
        record = enrolled(user)
        if record is None:
            raise ValidationError(
                'Turn on two-step sign-in first: sign in to the admin dashboard at /admin and follow the steps.',
                code='two_factor_required')
        if not check_code(user, record, self.cleaned_data.get('code', '')):
            raise ValidationError(
                'That authenticator code is not right. Use the current code from your app, or a recovery code.',
                code='wrong_code')


admin.site.login_form = TwoFactorLoginForm
admin.site.login_template = 'admin/two_factor_login.html'


@admin.register(TwoFactor)
class TwoFactorAdmin(admin.ModelAdmin):
    """Deleting an entry resets that admin's two-step sign-in (for a lost phone with no recovery codes)."""
    list_display = ['user', 'confirmed', 'createdAt']
    list_select_related = ['user']
    search_fields = ['user__email']
    fields = ['user', 'confirmed', 'createdAt']
    readonly_fields = fields

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
