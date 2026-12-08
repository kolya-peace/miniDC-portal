from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("topology_map", "0001_initial")]
    operations = [
        migrations.CreateModel(
            name="TopologyCanvasState",
            fields=[
                ("id", models.PositiveSmallIntegerField(default=1, editable=False, primary_key=True, serialize=False)),
                ("revision", models.PositiveIntegerField(default=0)),
                ("positions", models.JSONField(blank=True, default=dict)),
            ],
            options={"verbose_name": "Расположение топологии", "verbose_name_plural": "Расположение топологии"},
        ),
    ]
