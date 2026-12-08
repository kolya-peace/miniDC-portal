from django.contrib import admin
from .models import Service, Host, HostInterface, ProxmoxBridge
from topology_map.inlines import HostPlacementInline

class HostInterfaceInline(admin.TabularInline):
    model = HostInterface
    extra = 1

@admin.register(Host)
class HostAdmin(admin.ModelAdmin):
    inlines = [HostInterfaceInline, HostPlacementInline]

admin.site.register(Service)
admin.site.register(ProxmoxBridge)

