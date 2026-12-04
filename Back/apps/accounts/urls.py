from django.urls import path

from .views import GoogleCallbackView, GoogleLoginView, TeamView, PasswordView, ResetRequestView, ResetConfirmView, AddressDetailView, AddressListCreateView, CsrfView, LoginView, LogoutView, MeView, RegisterView

urlpatterns = [
    path("companies/<uuid:company_id>/team/", TeamView.as_view()),
    path("password/", PasswordView.as_view()),
    path("password/reset/", ResetRequestView.as_view()),
    path("password/confirm/", ResetConfirmView.as_view()),
    path("csrf/", CsrfView.as_view(), name="csrf"),
    path("register/", RegisterView.as_view(), name="register"),
    path("login/", LoginView.as_view(), name="login"),
    path("google/", GoogleLoginView.as_view(), name="google-login"),
    path("google/callback/", GoogleCallbackView.as_view(), name="google-callback"),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("me/", MeView.as_view(), name="me"),
    path("addresses/", AddressListCreateView.as_view(), name="address-list"),
    path("addresses/<uuid:pk>/", AddressDetailView.as_view(), name="address-detail"),
]
