from django.contrib import admin

from .models import Service, Host


admin.site.register(Service)
admin.site.register(Host)
