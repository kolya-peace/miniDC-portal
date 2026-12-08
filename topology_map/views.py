from collections import defaultdict
from django.conf import settings
from django.db.models import Prefetch
from django.shortcuts import render
from portal.models import Host, HostInterface
from .models import ExternalConnection, ExternalNetwork, HostPlacement, ProxmoxNode

PALETTE = ("#c0392b", "#7654be", "#126aa6", "#147a69", "#98600d", "#b13f78", "#5969ad", "#52753b")


def topology(request):
    interfaces = HostInterface.objects.select_related("bridge").order_by("name", "pk")
    hosts = list(Host.objects.filter(is_published=True).order_by("name", "pk").prefetch_related(Prefetch("interfaces", queryset=interfaces, to_attr="map_interfaces")))
    placements = {p.host_id: p for p in HostPlacement.objects.select_related("group").filter(host_id__in=[h.pk for h in hosts])}
    nodes = list(ProxmoxNode.objects.filter(is_published=True).select_related("group").prefetch_related("bridges"))
    externals = list(ExternalNetwork.objects.filter(is_published=True).select_related("group"))
    show_ips = getattr(settings, "SHOW_TOPOLOGY_IPS", False)
    bridges = {}
    items = []

    def add_bridge(bridge):
        bridges[bridge.pk] = {"id": bridge.pk, "name": bridge.name, "color": PALETTE[(bridge.pk - 1) % len(PALETTE)]}
        return bridges[bridge.pk]

    def group_data(placement):
        group = placement.group if placement and placement.group_id else None
        if group and group.is_published:
            return {"id": group.pk, "name": group.name, "color": group.color}
        return {"id": 0, "name": "Без группы", "color": "#777777"}

    for host in hosts:
        place = placements.get(host.pk)
        ports = []
        for iface in host.map_interfaces:
            bridge = add_bridge(iface.bridge) if iface.bridge_id else None
            ports.append({"name": iface.name, "bridge": bridge, "ip": str(iface.ip_address) if show_ips and iface.ip_address else ""})
        items.append({"id": f"host-{host.pk}", "name": host.name, "kind": host.get_host_type_display(), "vmid": host.vmid, "description": host.description, "level": place.level if place else 4, "order": place.order if place else 0, "group": group_data(place), "ports": ports})
    for node in nodes:
        ports = [{"name": "Участие ноды", "bridge": add_bridge(bridge), "ip": ""} for bridge in node.bridges.all()]
        items.append({"id": f"node-{node.pk}", "name": node.name, "kind": "Proxmox-нода", "vmid": None, "description": node.description, "level": node.level, "order": node.order, "group": group_data(node), "ports": ports})
    for external in externals:
        items.append({"id": f"external-{external.pk}", "name": external.name, "kind": "Внешняя сеть", "vmid": None, "description": external.description, "level": external.level, "order": external.order, "group": group_data(external), "ports": []})
    # Каждая группа отображается один раз на уровне; повтор на нескольких уровнях — визуальные части одной группы.
    grouped = defaultdict(lambda: defaultdict(list))
    group_meta = {}
    for item in items:
        grouped[item["level"]][item["group"]["id"]].append(item)
        group_meta[item["group"]["id"]] = item["group"]
    levels = []
    for level, groups in sorted(grouped.items()):
        buckets = []
        for group_id, cards in sorted(groups.items(), key=lambda p: (p[0] == 0, group_meta[p[0]]["name"].casefold(), p[0])):
            buckets.append({"group": group_meta[group_id], "items": sorted(cards, key=lambda x: (x["order"], x["name"].casefold(), x["id"]))})
        levels.append({"level": level, "buckets": buckets})
    links = ExternalConnection.objects.filter(is_published=True, node__is_published=True, external__is_published=True).order_by("pk")
    external_links = [{"from": f"node-{link.node_id}", "to": f"external-{link.external_id}", "label": link.label} for link in links]
    return render(request, "topology_map/topology.html", {"levels": levels, "bridges": sorted(bridges.values(), key=lambda b: (b["name"].casefold(), b["id"])), "external_links": external_links})
