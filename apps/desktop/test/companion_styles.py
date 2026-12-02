"""Apply Orbit's bundled styles only to the three managed dialogs and the deck-options page."""
import json
from pathlib import Path

import aqt
from aqt import gui_hooks
from aqt.qt import QTimer


def install_companion_styles():
    assets = Path(__file__).with_name("companion")
    controls = (assets / "controls.qss").read_text()
    options = json.dumps((assets / "deck-options.css").read_text())

    def dialog_opened(_manager, name, dialog):
        if name in ("Preferences", "AddonsDialog"):
            dialog.setStyleSheet(controls)

    def style_profiles():
        if aqt.mw.state == "profileManager" and aqt.mw.profileDiag:
            aqt.mw.profileDiag.setStyleSheet(controls)

    def state_changed(new, _old):
        if new == "profileManager":
            # Anki constructs this window after the state change hook returns.
            QTimer.singleShot(0, style_profiles)

    def deck_options(dialog):
        dialog.web.eval(f"""(() => {{
          const style = document.createElement('style');
          style.textContent = {options};
          document.head.append(style);
        }})()""")

    gui_hooks.dialog_manager_did_open_dialog.append(dialog_opened)
    gui_hooks.deck_options_did_load.append(deck_options)
    gui_hooks.state_did_change.append(state_changed)
