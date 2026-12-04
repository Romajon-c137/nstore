from django.contrib import admin

from .models import BlogPost, ContactRequest, PageBlock


@admin.register(BlogPost)
class BlogPostAdmin(admin.ModelAdmin):
    list_display = ("title", "slug", "is_active", "published_at")
    prepopulated_fields = {"slug": ("title",)}
    list_filter = ("is_active",)

@admin.register(PageBlock)
class PageBlockAdmin(admin.ModelAdmin):
    list_display = ("page", "block_type", "sort_order", "is_active")
    list_editable = ("sort_order", "is_active")

@admin.register(ContactRequest)
class ContactRequestAdmin(admin.ModelAdmin):
    list_display = ("name", "phone", "company", "created_at")
    readonly_fields = ("created_at", "updated_at")
