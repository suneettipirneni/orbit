"""Keep stock cards and their original Anki controls together in wide study windows."""
from aqt import gui_hooks
from aqt.qt import QEvent, QObject, QSizePolicy, QTimer, QWidget
from aqt.theme import theme_manager
from aqt.reviewer import Reviewer


class ReviewStage(QObject):
    def __init__(self, mw, header):
        super().__init__(mw)
        self.mw = mw
        self.header = header
        self.height = 0
        self.canvas = mw.centralWidget()
        self.grouped = False
        layout = mw.mainLayout
        self.space = [QWidget(self.canvas), QWidget(self.canvas)]
        for widget in self.space:
            widget.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Ignored)
            widget.hide()
        layout.insertWidget(layout.indexOf(header), self.space[0])
        layout.addWidget(self.space[1])
        self.above, self.below = (layout.indexOf(widget) for widget in self.space)
        self.face = layout.indexOf(mw.web)
        self.timer = QTimer(self)
        self.timer.setSingleShot(True)
        self.timer.timeout.connect(self.arrange)
        for widget in (self.canvas, header, mw.bottomWeb):
            widget.installEventFilter(self)
        self.arrange()
        gui_hooks.webview_did_receive_js_message.append(self.measure)

    def eventFilter(self, obj, event):
        if event.type() in (QEvent.Type.Resize, QEvent.Type.Show, QEvent.Type.Hide):
            self.timer.start(0)
        return False

    def measure(self, previous, message, context):
        if previous[0] or not isinstance(context, Reviewer) or not message.startswith("orbit:face-height:"):
            return previous
        value = message.removeprefix("orbit:face-height:")
        if self.mw.state == "review" and value.isascii() and value.isdigit() and len(value) <= 8:
            self.height = round(int(value) * self.mw.web.zoomFactor())
            self.arrange()
        return (True, None)

    def reset(self):
        self.height = 0
        self.arrange()

    def arrange(self):
        layout = self.mw.mainLayout
        above, face, below = 0, 1, 0
        grouped = self.height > 0 and self.mw.state == "review" and self.header.isVisible()
        if grouped != self.grouped:
            self.grouped = grouped
            paper = "#212328" if theme_manager.night_mode else "white"
            for widget in self.space:
                widget.setStyleSheet(f"background-color: {paper}")
                widget.setVisible(grouped)
            self.header.setProperty("grouped", grouped)
            self.header.style().unpolish(self.header)
            self.header.style().polish(self.header)
        if grouped:
            free = self.canvas.height() - self.header.height()
            if self.mw.bottomWeb.isVisible():
                free -= self.mw.bottomWeb.height()
            face = max(1, min(self.height, free))
            spare = max(0, free - face)
            # Reserve a stable top anchor until the face and controls need that space.
            above = min(spare, round(self.canvas.height() * .22))
            below = spare - above
        for index, weight in ((self.above, above), (self.face, face), (self.below, below)):
            if layout.stretch(index) != weight:
                layout.setStretch(index, weight)
