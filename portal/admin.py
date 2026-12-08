from django.contrib import admin
from .models import Service, Host, HostInterface, ProxmoxBridge

class HostInterfaceInline(admin.TabularInline):
    model = HostInterface
    extra = 1

@admin.register(Host)
class HostAdmin(admin.ModelAdmin):
    inlines = [HostInterfaceInline]

admin.site.register(Service)
admin.site.register(ProxmoxBridge)

