"""Exercise native management tools from the menus installed on Orbit's own window."""
from aqt.qt import QApplication, QTimer


class NativeToolsWorkflow:
    tools = (("actionNoteTypes", "Models"), ("actionPreferences", "Preferences"),
             ("actionAdd_ons", "AddonsDialog"))

    def __init__(self):
        self.index = 0
        self.opening = False

    def advance(self, mw, window):
        if self.index == len(self.tools):
            return True
        action_name, class_name = self.tools[self.index]
        if not self.opening:
            action = getattr(mw.form, action_name)
            assert any(entry.menu() and action in entry.menu().actions()
                       for entry in window.menuBar().actions()), f"{action_name} unavailable from Orbit menus"
            assert action.isEnabled()
            self.opening = True
            QTimer.singleShot(0, action.trigger)
        else:
            dialog = next((w for w in QApplication.topLevelWidgets()
                           if type(w).__name__ == class_name and w.isVisible()), None)
            if dialog:
                if class_name == "Models" and not dialog.models:
                    return False
                dialog.reject()
                self.index += 1
                self.opening = False
        return False
