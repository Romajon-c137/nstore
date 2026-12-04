from django.urls import path

from .management_api import ManagedProductsView, ManagedProductView, ManagementOverview, ManagementSync

urlpatterns = [
    path("overview/", ManagementOverview.as_view()),
    path("products/", ManagedProductsView.as_view()),
    path("products/<uuid:pk>/", ManagedProductView.as_view()),
    path("sync/", ManagementSync.as_view()),
]
