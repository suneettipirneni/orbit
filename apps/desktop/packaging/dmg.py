"""Finder layout for dmgbuild, invoked from the workspace root."""

format = "UDZO"
background = "apps/desktop/dist/installer.png"
files = ["apps/desktop/dist/Orbit.app"]
symlinks = {"Applications": "/Applications"}
icon_locations = {"Orbit.app": (166, 222), "Applications": (474, 222)}
window_rect = ((200, 200), (640, 400))
icon_size = 112
text_size = 14
default_view = "icon-view"
show_toolbar = False
show_sidebar = False
