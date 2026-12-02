from django.urls import path

from base.views import order_views as views
from base.views import payment_views

urlpatterns = [
    path('', views.OrderListView.as_view(), name='orders'),
    path('checkout/', payment_views.CheckoutView.as_view(), name='checkout'),
    path('stripe-webhook/', payment_views.StripeWebhookView.as_view(), name='stripe-webhook'),
    path('myorders/', views.MyOrdersView.as_view(), name='myorders'),

    path('<int:pk>/', views.OrderDetailView.as_view(), name='user-order'),
    path('<int:pk>/pay/', payment_views.ConfirmPaymentView.as_view(), name='pay'),
    path('<int:pk>/deliver/', views.OrderDeliverView.as_view(), name='order-delivered'),
]
