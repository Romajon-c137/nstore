from django.db import models

from apps.common.models import UUIDTimeStampedModel


class PageBlock(UUIDTimeStampedModel):
    page = models.SlugField(default="home")
    block_type = models.CharField(max_length=50)
    props = models.JSONField(default=dict)
    sort_order = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)
    class Meta:
        ordering = ["sort_order", "id"]

class BlogPost(UUIDTimeStampedModel):
    slug = models.SlugField(unique=True, max_length=255)
    title = models.CharField(max_length=255)
    excerpt = models.TextField(blank=True)
    body_html = models.TextField(blank=True)
    cover_image = models.CharField(max_length=1000, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=False)
    class Meta:
        ordering = ["-published_at", "id"]
    def __str__(self):
        return self.title

class ContactRequest(UUIDTimeStampedModel):
    name = models.CharField(max_length=200)
    phone = models.CharField(max_length=32)
    email = models.EmailField(blank=True)
    company = models.CharField(max_length=200, blank=True)
    segment = models.CharField(max_length=100, blank=True)
    comment = models.CharField(max_length=3000, blank=True)
    class Meta:
        ordering = ["-created_at"]
