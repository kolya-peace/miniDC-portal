from django.shortcuts import render

from .models import Service, Host

def home(request):
    services = Service.objects.filter(is_published=True).order_by("name")
    hosts = Host.objects.filter(is_published=True).prefetch_related("interfaces").order_by("name")

    context = {
        "services": services,
        "hosts": hosts,
    }
    return render(request, "portal/home.html", context)


