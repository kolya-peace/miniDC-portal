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

    def test_host_is_ordered_at_assigned_level_and_visible_group(self):
        from portal.models import Host
        from .models import HostPlacement

        host = Host.objects.create(name="test-host", vmid=9003, host_type="vm", is_published=True)
        group = DisplayGroup.objects.create(name="test-group", color="#123456", is_published=True)
        HostPlacement.objects.create(host=host, group=group, level=8, order=2)
        response = self.client.get(reverse("topology"))
        self.assertContains(response, "test-group")
        self.assertEqual(response.context["levels"][0]["level"], 8)
        self.assertContains(response, "test-host")
        group.is_published = False
        group.save()
        self.assertNotContains(self.client.get(reverse("topology")), "test-group")
