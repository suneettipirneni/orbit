"""Finder layout for dmgbuild, invoked from the workspace root."""

format = "UDZO"
files = ["apps/desktop/dist/Orbit.app"]
symlinks = {"Applications": "/Applications"}
icon_locations = {"Orbit.app": (145, 135), "Applications": (415, 135)}
window_rect = ((200, 200), (560, 300))
icon_size = 112
text_size = 14
default_view = "icon-view"
show_toolbar = False
show_sidebar = False
