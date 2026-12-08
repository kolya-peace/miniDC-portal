from django.contrib import admin
from .models import DisplayGroup, ExternalConnection, ExternalNetwork, HostPlacement, ProxmoxNode


@admin.register(DisplayGroup)
class DisplayGroupAdmin(admin.ModelAdmin):
    list_display = ("name", "color", "is_published")


@admin.register(HostPlacement)
class HostPlacementAdmin(admin.ModelAdmin):
    list_display = ("host", "group")
    exclude = ("level", "order")
    list_select_related = ("host", "group")


@admin.register(ProxmoxNode)
class ProxmoxNodeAdmin(admin.ModelAdmin):
    list_display = ("name", "group", "is_published")
    exclude = ("level", "order")
    filter_horizontal = ("bridges",)


@admin.register(ExternalNetwork)
class ExternalNetworkAdmin(admin.ModelAdmin):
    list_display = ("name", "group", "is_published")
    exclude = ("level", "order")


@admin.register(ExternalConnection)
class ExternalConnectionAdmin(admin.ModelAdmin):
    list_display = ("node", "external", "label", "is_published")

