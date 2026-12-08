from django.core.validators import RegexValidator
from django.db import models


color_validator = RegexValidator(r"^#[0-9A-Fa-f]{6}$", "Укажите цвет в формате #RRGGBB.")


class DisplayGroup(models.Model):
    name = models.CharField("Название", max_length=100, unique=True)
    color = models.CharField("Цвет", max_length=7, default="#7289a3", validators=[color_validator])
    is_published = models.BooleanField("Показывать группу", default=False)

    class Meta:
        verbose_name = "Группа на схеме"
        verbose_name_plural = "Группы на схеме"
        ordering = ["name"]

    def __str__(self):
        return self.name


class Placement(models.Model):
    group = models.ForeignKey(DisplayGroup, on_delete=models.SET_NULL, null=True, blank=True, verbose_name="Группа")
    level = models.IntegerField("Уровень", default=4, help_text="Меньшее значение размещается выше.")
    order = models.IntegerField("Порядок", default=0, help_text="Порядок элементов в пределах группы и уровня.")

    class Meta:
        abstract = True


class HostPlacement(Placement):
    host = models.OneToOneField("portal.Host", on_delete=models.CASCADE, related_name="map_placement", verbose_name="Хост")

    class Meta:
        verbose_name = "Размещение хоста"
        verbose_name_plural = "Размещение хостов"

    def __str__(self):
        return str(self.host)


class ProxmoxNode(Placement):
    name = models.CharField("Название", max_length=100, unique=True)
    description = models.TextField("Описание", blank=True)
    bridges = models.ManyToManyField("portal.ProxmoxBridge", blank=True, related_name="topology_nodes", verbose_name="Bridge с участием ноды")
    is_published = models.BooleanField("Показывать на сайте", default=False)

    class Meta:
        verbose_name = "Proxmox-нода"
        verbose_name_plural = "Proxmox-ноды"
        ordering = ["level", "order", "name"]

    def __str__(self):
        return self.name


class ExternalNetwork(Placement):
    name = models.CharField("Название", max_length=100, unique=True)
    description = models.TextField("Описание", blank=True)
    is_published = models.BooleanField("Показывать на сайте", default=False)

    class Meta:
        verbose_name = "Внешний объект"
        verbose_name_plural = "Внешние объекты"
        ordering = ["level", "order", "name"]

    def __str__(self):
        return self.name


class ExternalConnection(models.Model):
    node = models.ForeignKey(ProxmoxNode, on_delete=models.CASCADE, related_name="external_links", verbose_name="Proxmox-нода")
    external = models.ForeignKey(ExternalNetwork, on_delete=models.CASCADE, related_name="node_links", verbose_name="Внешний объект")
    label = models.CharField("Подпись линии", max_length=100, default="Внешнее подключение")
    is_published = models.BooleanField("Показывать связь", default=False)

    class Meta:
        verbose_name = "Внешняя связь"
        verbose_name_plural = "Внешние связи"
        constraints = [models.UniqueConstraint(fields=["node", "external"], name="topology_map_unique_external_link")]

    def __str__(self):
        return f"{self.node} — {self.external}"


class TopologyCanvasState(models.Model):
    """Единственный снимок ручного размещения; сетевые модели не изменяются."""
    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    revision = models.PositiveIntegerField(default=0)
    positions = models.JSONField(default=dict, blank=True)

    class Meta:
        verbose_name = "Расположение топологии"
        verbose_name_plural = "Расположение топологии"
