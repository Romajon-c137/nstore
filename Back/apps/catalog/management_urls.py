from django.urls import path

from .management_api import ManagedCustomersView, ManagedCustomerView, ManagedInvoiceView, ManagedProductsView, ManagedProductView, ManagementOverview, ManagementSync

urlpatterns = [
    path("overview/", ManagementOverview.as_view()),
    path("products/", ManagedProductsView.as_view()),
    path("products/<uuid:pk>/", ManagedProductView.as_view()),
    path("customers/", ManagedCustomersView.as_view()),
    path("customers/<uuid:pk>/", ManagedCustomerView.as_view()),
    path("customers/<uuid:customer_id>/orders/<uuid:pk>/invoice/", ManagedInvoiceView.as_view()),
    path("sync/", ManagementSync.as_view()),
]
