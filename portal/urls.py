from django.urls import path
from . import views
from topology_map import views as map_views

urlpatterns = [
    path("", views.home, name="home"),
    path("topology/", map_views.topology, name="topology"),
    path("topology/layout/", map_views.save_layout, name="save_topology_layout"),
]
