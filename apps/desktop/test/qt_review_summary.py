"""Review summary presentation for the compatibility host."""
from aqt import gui_hooks
from aqt.qt import QStackedWidget, QUrl, QWebEngineView


class QtReviewSummary:
    def __init__(self, mw, workspace_url):
        self.mw = mw
        self.stack = QStackedWidget(mw)
        self.native = mw.takeCentralWidget()
        self.stack.addWidget(self.native)
        mw.setCentralWidget(self.stack)
        self.url = QUrl(workspace_url)
        self.url.setPath("/review-summary")
        self.view = None
        gui_hooks.operation_did_execute.append(self.refresh)

    def open(self, token, title):
        self.original_title = self.mw.windowTitle()
        self.view = QWebEngineView(self.mw)
        self.view.setObjectName("orbitReviewSummary")
        self.stack.addWidget(self.view)
        self.stack.setCurrentWidget(self.view)
        self.mw.setWindowTitle(title)
        self.view.setUrl(self.url)
        self.view.show()
        self.view.setFocus()

    def close(self):
        self.view.hide()
        self.stack.setCurrentWidget(self.native)
        self.stack.removeWidget(self.view)
        self.view.deleteLater()
        self.view = None
        self.mw.setWindowTitle(self.original_title)

    def refresh(self, *_):
        if self.view:
            self.view.page().runJavaScript("window.dispatchEvent(new Event('orbit:refresh'))")
