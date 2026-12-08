from django.db import models


class Service(models.Model):
    class Status(models.TextChoices):
        PLANNED = "planned", "Планируется"
        IN_PROGRESS = "in_progress", "В прогрессе"
        ACTIVE = "active", "Работает"

    name = models.CharField(
        "Название",
        max_length=100,
    )

    description = models.TextField(
        "Описание",
        blank=True,
    )

    url = models.URLField(
        "Ссылка",
        blank=True,
    )

    status = models.CharField(
        "Статус",
        max_length=20,
        choices=Status.choices,
        default=Status.PLANNED,
    )

    is_published = models.BooleanField(
        "Показывать на сайте",
        default=False,
    )

    def __str__(self):
        return self.name

class Host(models.Model):
    class HostType(models.TextChoices):
        VM = "vm", "VM"
        LXC = "lxc", "LXC"

    name = models.CharField(
        "Название",
        max_length=100,
    )

    host_type = models.CharField(
        "Тип",
        max_length=10,
        choices=HostType.choices,
    )

    vmid = models.PositiveIntegerField(
        "VMID",
        unique=True,
    )

    description = models.TextField(
        "Назначение",
        blank=True,
    )

    is_published = models.BooleanField(
        "Показывать на сайте",
        default=False,
    )

    def __str__(self):
        return self.name

class ProxmoxBridge(models.Model):
    name = models.CharField(
        "Название",
        max_length=50,
    )

    comment = models.TextField(
        "Комментарий",
        blank=True,
    )

    def __str__(self):
        return self.name

class HostInterface(models.Model):
    host = models.ForeignKey(
        Host,
        on_delete=models.CASCADE,
        related_name="interfaces",
        verbose_name="Хост",
    )

    name = models.CharField(
        "Название интерфейса",
        max_length=50,
    )

    bridge = models.ForeignKey(
        ProxmoxBridge,
        on_delete=models.PROTECT,
        related_name="interfaces",
        verbose_name="Bridge",
        blank=True,
        null=True,
    )

    ip_address = models.GenericIPAddressField(
        "IP-адрес",
        blank=True,
        null=True,
    )

    def __str__(self):
        return f"{self.host.name}: {self.name}"

