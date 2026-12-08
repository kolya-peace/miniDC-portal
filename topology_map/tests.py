from django.core.exceptions import ValidationError
from django.test import TestCase
from django.urls import reverse
from .models import DisplayGroup, ExternalConnection, ExternalNetwork, ProxmoxNode


class MapTests(TestCase):
    def test_only_published_external_links_are_shown(self):
        node = ProxmoxNode.objects.create(name="test-pve", level=1, is_published=True)
        internet = ExternalNetwork.objects.create(name="test-internet", level=0, is_published=True)
        hidden = ExternalNetwork.objects.create(name="hidden-internet", level=0, is_published=False)
        ExternalConnection.objects.create(node=node, external=internet, label="NAT test", is_published=True)
        ExternalConnection.objects.create(node=node, external=hidden, label="hidden-label", is_published=True)
        response = self.client.get(reverse("topology"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "test-pve")
        self.assertContains(response, "test-internet")
        self.assertNotContains(response, "hidden-internet")
        self.assertNotContains(response, "hidden-label")
        self.assertEqual(len(response.context["external_links"]), 1)

    def test_invalid_group_color_is_rejected(self):
        with self.assertRaises(ValidationError):
            DisplayGroup(name="bad", color="red; invalid").full_clean()

    def test_existing_hosts_and_node_share_bridge_and_hidden_hosts_do_not_leak(self):
        from portal.models import Host, HostInterface, ProxmoxBridge

        bridge = ProxmoxBridge.objects.create(name="vmbr-test")
        host = Host.objects.create(name="visible-vm", vmid=9001, host_type="vm", is_published=True)
        hidden = Host.objects.create(name="private-vm", vmid=9002, host_type="vm", is_published=False)
        HostInterface.objects.create(host=host, name="net0", bridge=bridge, ip_address="192.0.2.1")
        HostInterface.objects.create(host=hidden, name="net0", bridge=bridge)
        node = ProxmoxNode.objects.create(name="node-for-vm", level=1, is_published=True)
        node.bridges.add(bridge)
        response = self.client.get(reverse("topology"))
        self.assertContains(response, "visible-vm")
        self.assertContains(response, "node-for-vm")
        self.assertContains(response, "vmbr-test")
        self.assertNotContains(response, "private-vm")
        self.assertNotContains(response, "192.0.2.1")
        self.assertEqual(len(response.context["bridges"]), 1)

    def test_host_is_placed_in_visible_group_without_levels(self):
        from portal.models import Host
        from .models import HostPlacement

        host = Host.objects.create(name="test-host", vmid=9003, host_type="vm", is_published=True)
        group = DisplayGroup.objects.create(name="test-group", color="#123456", is_published=True)
        HostPlacement.objects.create(host=host, group=group, level=8, order=2)
        response = self.client.get(reverse("topology"))
        self.assertContains(response, "test-group")
        self.assertEqual(response.context["buckets"][0]["group"]["name"], "test-group")
        self.assertContains(response, "test-host")
        group.is_published = False
        group.save()
        self.assertNotContains(self.client.get(reverse("topology")), "test-group")


class CanvasSaveTests(TestCase):
    def setUp(self):
        from django.contrib.auth import get_user_model
        from portal.models import Host
        self.admin = get_user_model().objects.create_superuser(username="admin-test", password="test-pass-12345")
        self.viewer = get_user_model().objects.create_user(username="viewer-test", password="test-pass-12345")
        self.host = Host.objects.create(name="visible", vmid=9801, host_type="vm", is_published=True)
        self.key = f"host-{self.host.pk}"
        self.url = reverse("save_topology_layout")

    def send(self, revision=0, positions=None):
        import json
        if positions is None:
            positions = {self.key: {"x": 100, "y": 150, "w": 260, "h": 90}}
        return self.client.post(self.url, data=json.dumps({"revision": revision, "positions": positions}), content_type="application/json")

    def test_viewer_and_anonymous_cannot_save(self):
        self.assertEqual(self.send().status_code, 403)
        self.client.force_login(self.viewer)
        self.assertEqual(self.send().status_code, 403)

    def test_save_reload_and_optimistic_conflict(self):
        from .models import TopologyCanvasState
        self.client.force_login(self.admin)
        self.assertEqual(self.send().status_code, 200)
        state = TopologyCanvasState.objects.get(pk=1)
        self.assertEqual(state.revision, 1)
        self.assertEqual(state.positions[self.key]["x"], 100)
        self.assertEqual(self.send().status_code, 409)
        self.assertEqual(self.client.get(reverse("topology")).context["layout"]["positions"][self.key]["y"], 150)

    def test_invalid_or_hidden_object_does_not_save(self):
        from portal.models import Host
        self.client.force_login(self.admin)
        hidden = Host.objects.create(name="hidden", vmid=9802, host_type="vm", is_published=False)
        bad = {f"host-{hidden.pk}": {"x":0,"y":0,"w":260,"h":90}}
        self.assertEqual(self.send(positions=bad).status_code, 400)
        bad = {self.key: {"x":-20001,"y":0,"w":260,"h":90}}
        self.assertEqual(self.send(positions=bad).status_code, 400)

    def test_csrf_required_for_session(self):
        import json
        from django.test import Client
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.admin)
        payload = {"revision":0,"positions":{self.key:{"x":1,"y":1,"w":260,"h":90}}}
        self.assertEqual(client.post(self.url, data=json.dumps(payload), content_type="application/json").status_code, 403)

    def test_negative_coordinates_round_trip_for_host_and_group(self):
        from .models import HostPlacement
        group = DisplayGroup.objects.create(name="signed-group", is_published=True)
        HostPlacement.objects.create(host=self.host, group=group)
        self.client.force_login(self.admin)
        positions = {
            self.key: {"x": 20, "y": 45, "w": 260, "h": 90},
            f"group-{group.pk}": {"x": -450, "y": -350, "w": 600, "h": 300},
        }
        self.assertEqual(self.send(positions=positions).status_code, 200)
        response = self.client.get(reverse("topology"))
        self.assertEqual(response.context["layout"]["positions"], positions)
        HostPlacement.objects.filter(host=self.host).delete()
        positions = {self.key: {"x": -320, "y": -240, "w": 260, "h": 90}}
        self.assertEqual(self.send(revision=1, positions=positions).status_code, 200)
        response = self.client.get(reverse("topology"))
        self.assertEqual(response.context["layout"]["positions"][self.key], positions[self.key])

    def make_bridge_junction(self):
        from portal.models import Host, HostInterface, ProxmoxBridge
        bridge = ProxmoxBridge.objects.create(name="vmbr-junction-test")
        other = Host.objects.create(name="other-member", vmid=9803, host_type="vm", is_published=True)
        HostInterface.objects.create(host=self.host, name="net0", bridge=bridge)
        HostInterface.objects.create(host=self.host, name="net1", bridge=bridge)
        HostInterface.objects.create(host=other, name="net0", bridge=bridge)
        node = ProxmoxNode.objects.create(name="third-member", is_published=True)
        node.bridges.add(bridge)
        return bridge, node

    def test_junction_coordinate_round_trip_and_conflict(self):
        bridge, node = self.make_bridge_junction()
        self.client.force_login(self.admin)
        key = f"junction-{bridge.pk}"
        position = {key: {"x": -320, "y": 470}}
        self.assertEqual(self.send(positions=position).status_code, 200)
        response = self.client.get(reverse("topology"))
        self.assertEqual(response.context["layout"]["positions"][key], position[key])
        self.assertEqual(self.send(positions=position).status_code, 409)
        node.is_published = False
        node.save()
        # Two distinct published members, even with repeated ports, have no junction.
        self.assertNotIn(key, self.client.get(reverse("topology")).context["layout"]["positions"])
        self.assertEqual(self.send(revision=1, positions=position).status_code, 400)

    def test_invalid_junction_data_is_rejected(self):
        bridge, _ = self.make_bridge_junction()
        self.client.force_login(self.admin)
        key = f"junction-{bridge.pk}"
        for value in ({"x": True, "y": 1}, {"x": 1.5, "y": 1},
                      {"x": 20001, "y": 1}, {"x": 1, "y": 2, "w": 100, "h": 50}):
            with self.subTest(value=value):
                self.assertEqual(self.send(positions={key: value}).status_code, 400)
        self.assertEqual(self.send(positions={"junction-99999": {"x": 1, "y": 2}}).status_code, 400)
