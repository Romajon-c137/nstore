from django.urls import path

from .views import CatalogInvoiceView, CheckoutView, OrderDetailView, OrderInvoiceView, OrderListView

urlpatterns = [
    path("checkout/", CheckoutView.as_view(), name="checkout"),
    path("catalog-invoice/", CatalogInvoiceView.as_view(), name="catalog-invoice"),
    path("orders/", OrderListView.as_view(), name="order-list"),
    path("orders/<uuid:pk>/", OrderDetailView.as_view(), name="order-detail"),
    path("orders/<uuid:pk>/invoice/", OrderInvoiceView.as_view(), name="order-invoice"),
]
