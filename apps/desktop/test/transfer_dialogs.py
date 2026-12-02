"""Interact with Qt's file pickers in isolated tests."""
from aqt.qt import QApplication, QDialogButtonBox, QFileDialog, QLineEdit, QMessageBox


def top(kind):
    return next((w for w in QApplication.topLevelWidgets() if isinstance(w, kind) and w.isVisible()), None)


def choose_file(path=None):
    def choose():
        dialog = top(QFileDialog)
        if not dialog:
            return False
        box = dialog.findChild(QDialogButtonBox)
        if path is None:
            box.button(QDialogButtonBox.StandardButton.Cancel).click()
        else:
            dialog.findChild(QLineEdit, "fileNameEdit").setText(str(path))
            accept = next(b for b in box.buttons() if box.buttonRole(b) == QDialogButtonBox.ButtonRole.AcceptRole)
            if not accept.isEnabled():
                return False
            accept.click()
        return True
    return choose


def answer(yes):
    def choose():
        dialog = top(QMessageBox)
        if not dialog:
            return False
        choice = QMessageBox.StandardButton.Yes if yes else QMessageBox.StandardButton.No
        button = dialog.button(choice)
        assert button, dialog.text()
        button.click()
        return True
    return choose


prompt = "document.querySelector('[data-slot=dialog-content]')"
