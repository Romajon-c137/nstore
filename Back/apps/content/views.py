from django.db import transaction
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import generics, serializers

from apps.integrations.models import OutboxEvent

from .models import BlogPost, ContactRequest, PageBlock


class BlockSerializer(serializers.ModelSerializer):
    class Meta:
        model = PageBlock
        fields = ["id", "block_type", "props", "sort_order"]

class PostSerializer(serializers.ModelSerializer):
    class Meta:
        model = BlogPost
        fields = ["slug", "title", "excerpt", "body_html", "cover_image", "published_at"]

class RequestSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContactRequest
        fields = ["id", "name", "phone", "email", "company", "segment", "comment"]
        read_only_fields = ["id"]

class BlocksView(generics.ListAPIView):
    serializer_class = BlockSerializer
    pagination_class = None
    def get_queryset(self):
        return PageBlock.objects.filter(page=self.request.query_params.get("page", "home"), is_active=True)

class PostsView(generics.ListAPIView):
    serializer_class = PostSerializer
    pagination_class = None
    def get_queryset(self):
        return BlogPost.objects.filter(is_active=True, published_at__lte=timezone.now())

class PostView(generics.RetrieveAPIView):
    serializer_class = PostSerializer
    lookup_field = "slug"
    def get_queryset(self):
        return BlogPost.objects.filter(is_active=True, published_at__lte=timezone.now())

@method_decorator(csrf_protect, name="dispatch")
class RequestView(generics.CreateAPIView):
    serializer_class = RequestSerializer
    throttle_scope = "contact"
    @transaction.atomic
    def perform_create(self, serializer):
        contact = serializer.save()
        OutboxEvent.objects.create(topic="contact.submit_to_crm", aggregate_id=contact.id, payload={field: getattr(contact, field) for field in ["name", "phone", "email", "company", "segment", "comment"]})
