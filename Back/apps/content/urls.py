from django.urls import path

from .views import BlocksView, PostsView, PostView, RequestView

urlpatterns = [path("blocks/", BlocksView.as_view()), path("posts/", PostsView.as_view()), path("posts/<slug:slug>/", PostView.as_view()), path("requests/", RequestView.as_view())]
