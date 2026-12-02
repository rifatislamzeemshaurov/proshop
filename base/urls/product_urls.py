from django.urls import path

from base.views import product_views as views

urlpatterns = [
    path('', views.ProductListView.as_view(), name='products'),
    path('all/', views.AllProductsView.as_view(), name='products-all'),
    path('top/', views.TopProductsView.as_view(), name='top-products'),
    path('categories/', views.CategoryListView.as_view(), name='product-categories'),
    path('create/', views.ProductCreateView.as_view(), name='product-create'),
    path('upload/', views.ImageUploadView.as_view(), name='image-upload'),

    path('<int:pk>/', views.ProductDetailView.as_view(), name='product'),
    path('<int:pk>/reviews/', views.ProductReviewsView.as_view(), name='product-reviews'),
    path('update/<int:pk>/', views.ProductUpdateView.as_view(), name='product-update'),
    path('delete/<int:pk>/', views.ProductDeleteView.as_view(), name='product-delete'),
]
