import json
from collections import defaultdict
from django.conf import settings
from django.db import transaction
from django.db.models import F, Prefetch
from django.http import JsonResponse
from django.shortcuts import render
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_POST
from portal.models import Host, HostInterface
from .models import ExternalConnection, ExternalNetwork, HostPlacement, ProxmoxNode, TopologyCanvasState

PALETTE = ("#c0392b", "#7654be", "#126aa6", "#147a69", "#98600d", "#b13f78", "#5969ad", "#52753b")


def can_edit(user):
    return bool(user.is_authenticated and user.is_active and user.is_staff and user.has_perm("topology_map.change_topologycanvasstate"))


def topology_data():
    interfaces = HostInterface.objects.select_related("bridge").order_by("name", "pk")
    hosts = list(Host.objects.filter(is_published=True).order_by("name", "pk").prefetch_related(Prefetch("interfaces", queryset=interfaces, to_attr="map_interfaces")))
    placements = {p.host_id: p for p in HostPlacement.objects.select_related("group").filter(host_id__in=[h.pk for h in hosts])}
    nodes = list(ProxmoxNode.objects.filter(is_published=True).select_related("group").prefetch_related("bridges"))
    externals = list(ExternalNetwork.objects.filter(is_published=True).select_related("group"))
    show_ips = getattr(settings, "SHOW_TOPOLOGY_IPS", False)
    bridges, items = {}, []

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
        items.append({"id": f"host-{host.pk}", "name": host.name, "kind": host.get_host_type_display(), "vmid": host.vmid, "description": host.description, "group": group_data(place), "ports": ports})
    for node in nodes:
        ports = [{"name": "Участие ноды", "bridge": add_bridge(bridge), "ip": ""} for bridge in node.bridges.all()]
        items.append({"id": f"node-{node.pk}", "name": node.name, "kind": "Proxmox-нода", "vmid": None, "description": node.description, "group": group_data(node), "ports": ports})
    for external in externals:
        items.append({"id": f"external-{external.pk}", "name": external.name, "kind": "Внешняя сеть", "vmid": None, "description": external.description, "group": group_data(external), "ports": []})
    groups, metadata = defaultdict(list), {}
    for item in items:
        groups[item["group"]["id"]].append(item)
        metadata[item["group"]["id"]] = item["group"]
    buckets = [{"group": metadata[gid], "items": sorted(cards, key=lambda x: (x["name"].casefold(), x["id"]))} for gid, cards in sorted(groups.items(), key=lambda p: (p[0] == 0, metadata[p[0]]["name"].casefold(), p[0]))]
    links = ExternalConnection.objects.filter(is_published=True, node__is_published=True, external__is_published=True).order_by("pk")
    external_links = [{"from": f"node-{link.node_id}", "to": f"external-{link.external_id}", "label": link.label} for link in links]
    valid_ids = {item["id"] for item in items} | {f"group-{gid}" for gid in groups if gid}
    bridge_members = defaultdict(set)
    for item in items:
        for port in item["ports"]:
            if port["bridge"]:
                bridge_members[port["bridge"]["id"]].add(item["id"])
    valid_ids |= {f"junction-{bid}" for bid, members in bridge_members.items() if len(members) >= 3}
    return buckets, sorted(bridges.values(), key=lambda b: (b["name"].casefold(), b["id"])), external_links, valid_ids


@ensure_csrf_cookie
def topology(request):
    buckets, bridges, external_links, valid_ids = topology_data()
    state = TopologyCanvasState.objects.filter(pk=1).first()
    stored = state.positions if state and isinstance(state.positions, dict) else {}
    positions = {key: value for key, value in stored.items() if key in valid_ids}
    return render(request, "topology_map/topology.html", {"buckets": buckets, "bridges": bridges, "external_links": external_links, "layout": {"revision": state.revision if state else 0, "positions": positions}, "can_edit_layout": can_edit(request.user)})


@require_POST
@csrf_protect
def save_layout(request):
    if not can_edit(request.user):
        return JsonResponse({"error": "Нет прав на изменение схемы."}, status=403)
    if len(request.body) > 250000:
        return JsonResponse({"error": "Слишком большой запрос."}, status=400)
    try:
        payload = json.loads(request.body)
        revision, positions = payload["revision"], payload["positions"]
        if type(revision) is not int or revision < 0 or not isinstance(positions, dict):
            raise ValueError
        _, _, _, valid_ids = topology_data()
        if len(positions) > 2000 or not set(positions).issubset(valid_ids):
            raise ValueError
        clean = {}
        for key, value in positions.items():
            is_junction = key.startswith("junction-")
            fields = {"x", "y"} if is_junction else {"x", "y", "w", "h"}
            if not isinstance(value, dict) or set(value) != fields:
                raise ValueError
            if any(type(value[f]) is not int for f in fields):
                raise ValueError
            if not (-20000 <= value["x"] <= 20000 and -20000 <= value["y"] <= 20000):
                raise ValueError
            if not is_junction and not (100 <= value["w"] <= 5000 and 50 <= value["h"] <= 5000):
                raise ValueError
            clean[key] = value
    except (ValueError, KeyError, TypeError, json.JSONDecodeError):
        return JsonResponse({"error": "Некорректные данные расположения."}, status=400)
    with transaction.atomic():
        state, _ = TopologyCanvasState.objects.get_or_create(pk=1)
        # CAS: защищает от перезаписи другой сохранённой версии и на SQLite.
        positions_merged = dict(state.positions) if isinstance(state.positions, dict) else {}
        positions_merged.update(clean)
        changed = TopologyCanvasState.objects.filter(pk=1, revision=revision).update(positions=positions_merged, revision=F("revision") + 1)
        if not changed:
            return JsonResponse({"error": "Схема уже изменена другим пользователем. Обновите страницу."}, status=409)
    return JsonResponse({"revision": revision + 1})
