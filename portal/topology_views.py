"""Представление страницы подключений интерфейсов к Proxmox bridge."""
from django.conf import settings
from django.db.models import Prefetch
from django.shortcuts import render

from .models import Host, HostInterface

PALETTE = ("#c0392b", "#7654be", "#126aa6", "#147a69", "#98600d", "#b13f78", "#5969ad", "#52753b")


def topology(request):
    interfaces = HostInterface.objects.select_related("bridge").order_by("name", "pk")
    hosts = list(
        Host.objects.filter(is_published=True)
        .order_by("name", "pk")
        .prefetch_related(Prefetch("interfaces", queryset=interfaces, to_attr="topology_interfaces"))
    )
    bridges_by_id = {}
    for host in hosts:
        for interface in host.topology_interfaces:
            if interface.bridge_id is not None:
                bridge = interface.bridge
                bridges_by_id[bridge.pk] = {
                    "id": bridge.pk,
                    "name": bridge.name,
                    "color": PALETTE[(bridge.pk - 1) % len(PALETTE)],
                }
    bridges = sorted(bridges_by_id.values(), key=lambda item: (item["name"].casefold(), item["id"]))
    colors = {bridge["id"]: bridge["color"] for bridge in bridges}
    for host in hosts:
        for interface in host.topology_interfaces:
            interface.topology_color = colors.get(interface.bridge_id, "#777777")
    return render(request, "portal/topology.html", {
        "hosts": hosts,
        "bridges": bridges,
        "show_topology_ips": getattr(settings, "SHOW_TOPOLOGY_IPS", False),
    })
