"""Qt owns one open collection. Both Orbit and Anki operate on that same instance."""
import json
import os
import sys
import threading
from profile_runtime import profile_base

import aqt
from aqt import gui_hooks
from aqt.qt import QObject, QEvent, QMainWindow, QTimer, QUrl, QWebEngineView, pyqtSignal

from review_chrome import install_review_chrome
from companion_styles import install_companion_styles
from study_window import StudyWindow
from qt_review_summary import QtReviewSummary
from microphone import request_microphone
from text_import_commands import TextImports
from sync_session import SyncSession
from menu import install_menu
from card_preview import CardPreview
from workspace_prompts import WorkspacePrompts
from full_sync_choice import FullSyncChoice
from sync_notices import SyncNotices
from media_shutdown import MediaShutdown
from sync_progress import SyncProgress
from workspace_rpc import dispatch
from backup_commands import guard_automatic_backups
from collection_snapshot import allow_snapshot_readers


class Workspace(QMainWindow):
    quitting = False

    def closeEvent(self, event):
        event.ignore()
        if not self.quitting:
            self.quitting = True
            self.hide()
            aqt.mw.unloadProfileAndExit()


class Desktop(QObject):
    request = pyqtSignal(object)
    disconnected = pyqtSignal()

    def __init__(self):
        super().__init__()
        guard_automatic_backups(aqt.mw)
        self.window = Workspace()
        self.window.setWindowTitle("Orbit")
        self.window.resize(1240, 800)
        self.web = QWebEngineView(self.window)
        self.window.setCentralWidget(self.web)
        self.imports = TextImports()
        self.prompts = WorkspacePrompts(lambda: self.web.page().runJavaScript(
            "window.dispatchEvent(new Event('orbit:promptChanged'))"))
        self.sync = SyncSession(lambda: self.web.page().runJavaScript(
            "window.dispatchEvent(new Event('orbit:syncActivity'))"
        ), SyncProgress(self.prompts))
        FullSyncChoice(self.prompts)
        SyncNotices(self.prompts)
        gui_hooks.profile_will_close.append(self.prompts.cancel_all)
        self.request.connect(lambda req: dispatch(req, self.show_preview, self.study, self.sync, self.imports, self.prompts))
        self.media_shutdown = MediaShutdown(aqt.mw, self.prompts, self.window.show, self.window.hide,
                                           lambda: self.window.quitting)
        self.disconnected.connect(self.host_lost)
        self.preview = None
        self.started = False

    def host_lost(self):
        self.media_shutdown.host_lost()
        aqt.mw.can_auto_sync = lambda: False
        self.window.close()

    def open(self):
        aqt.mw.installEventFilter(self)
        aqt.mw.hide()
        if not self.started:
            self.started = True
            install_menu(self.window, aqt.mw, lambda name: self.web.page().runJavaScript(
                "window.dispatchEvent(new Event(" + json.dumps("orbit:" + name) + "))"
            ))
            self.web.page().permissionRequested.connect(
                lambda permission: request_microphone(self.prompts, os.environ["ORBIT_WORKSPACE_URL"], permission))
            threading.Thread(target=self.read_requests, daemon=True).start()
        # A restored or switched collection may reuse IDs. Start with a fresh workspace.
        self.web.setUrl(QUrl(os.environ["ORBIT_WORKSPACE_URL"]))
        self.window.show()
        self.window.raise_()
        self.window.activateWindow()
        self.refresh()

    def collection_loaded(self, *_):
        # A whole-collection import can reuse card and deck IDs in the same profile.
        if self.window.isVisible():
            self.close_preview()
            self.study.clear()
            self.web.reload()

    def refresh(self, *_):
        self.web.page().runJavaScript("window.dispatchEvent(new Event('orbit:refresh'))")

    def eventFilter(self, obj, event):
        if obj is aqt.mw and event.type() == QEvent.Type.Close and self.window.isVisible():
            event.ignore()
            obj.hide()
            if aqt.mw.col:
                self.study.window_closed()
            self.window.activateWindow()
            self.refresh()
            return True
        return super().eventFilter(obj, event)

    def browse_cards(self, query):
        self.web.page().runJavaScript(
            "window.dispatchEvent(new CustomEvent('orbit:browse', {detail:" + json.dumps(query) + "}))")
        self.window.show()
        self.window.raise_()
        self.window.activateWindow()

    def close_preview(self):
        if self.preview:
            self.preview.close()

    def show_preview(self, card):
        self.close_preview()
        def restore_workspace():
            self.preview = None
            if self.window.isVisible():
                self.window.activateWindow()
                self.web.setFocus()
        self.preview = CardPreview(aqt.mw, card, restore_workspace)
        self.preview.open()
        self.preview.raise_()
        self.preview.activateWindow()

    def read_requests(self):
        for line in sys.stdin:
            self.request.emit(json.loads(line))
        self.disconnected.emit()



def run():
    install_companion_styles()
    base = profile_base()
    gui_hooks.collection_did_load.append(allow_snapshot_readers)
    gui_hooks.collection_did_temporarily_close.append(allow_snapshot_readers)

    desktop = None

    def open_workspace():
        nonlocal desktop
        if desktop is None:
            desktop = Desktop()
            desktop.study = StudyWindow(aqt.mw, desktop.browse_cards, QtReviewSummary(aqt.mw, os.environ["ORBIT_WORKSPACE_URL"]))
            install_review_chrome(aqt.mw, desktop.study)
            gui_hooks.operation_did_execute.append(desktop.refresh)
            gui_hooks.sync_did_finish.append(desktop.refresh)
            gui_hooks.collection_did_load.append(desktop.collection_loaded)
            gui_hooks.profile_will_close.append(desktop.close_preview)
            def close_workspace():
                desktop.window.hide()

            gui_hooks.profile_will_close.append(close_workspace)
        QTimer.singleShot(0, desktop.open)

    gui_hooks.profile_did_open.append(open_workspace)
    aqt._run(["Orbit", "--base=" + str(base)])


if __name__ == "__main__":
    run()
