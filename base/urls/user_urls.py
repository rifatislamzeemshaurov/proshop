from django.urls import path

from base.views import saved_views, two_factor_views
from base.views import user_views as views

urlpatterns = [
    path('login/', views.LoginView.as_view(), name='token_obtain_pair'),
    path('login/code/', two_factor_views.LoginCodeView.as_view(), name='login-code'),
    path('logout/', views.LogoutView.as_view(), name='logout'),
    path('token/refresh/', views.RefreshView.as_view(), name='token_refresh'),

    path('register/', views.RegisterView.as_view(), name='register'),
    path('activate/', views.ActivateView.as_view(), name='activate'),
    path('activate/resend/', views.ResendActivationView.as_view(), name='activate-resend'),

    path('password/forgot/', views.ForgotPasswordView.as_view(), name='password-forgot'),
    path('password/check/', views.CheckResetLinkView.as_view(), name='password-check'),
    path('password/reset/', views.ResetPasswordView.as_view(), name='password-reset'),

    path('profile/', views.ProfileView.as_view(), name='users-profile'),
    path('profile/update/', views.ProfileUpdateView.as_view(), name='user-profile-update'),

    path('two-factor/setup/', two_factor_views.SetupView.as_view(), name='two-factor-setup'),
    path('two-factor/enable/', two_factor_views.EnableView.as_view(), name='two-factor-enable'),
    path('two-factor/recovery-codes/', two_factor_views.RecoveryCodesView.as_view(), name='two-factor-recovery'),

    path('saved/', saved_views.SavedListView.as_view(), name='saved'),
    path('saved/<int:pk>/', saved_views.SavedItemView.as_view(), name='saved-item'),

    path('', views.UserListView.as_view(), name='users'),
    path('<int:pk>/', views.UserDetailView.as_view(), name='user'),
    path('update/<int:pk>/', views.UserUpdateView.as_view(), name='user-update'),
    path('delete/<int:pk>/', views.UserDeleteView.as_view(), name='user-delete'),
]
