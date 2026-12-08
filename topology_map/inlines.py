from django.contrib import admin
from .models import HostPlacement


class HostPlacementInline(admin.StackedInline):
    model = HostPlacement
    exclude = ("level", "order")
    extra = 0
    max_num = 1
    verbose_name = "Положение на схеме"
    verbose_name_plural = "Положение на схеме"
