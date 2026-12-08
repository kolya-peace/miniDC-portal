from django.urls import path
from . import views, topology_views

urlpatterns = [
    path("", views.home, name="home"),
    path("topology/", topology_views.topology, name="topology"),
]
