"""Queue context and session actions for the independent Anki review window."""
from pathlib import Path

from aqt.qt import (QFontMetrics, QHBoxLayout, QIcon, QLabel, QPushButton, QSize,
                    QSizePolicy, Qt, QVBoxLayout, QWidget)


class ReviewHeader(QWidget):
    def __init__(self, mw, edit, more, end):
        super().__init__(mw)
        assets = Path(__file__).with_name("companion")
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Fixed)
        self.setObjectName("orbitReviewHeader")
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground)
        self.setStyleSheet((assets / "review-header.qss").read_text())
        self.deck_name = ""
        self.row = QHBoxLayout(self)
        self.row.setSpacing(8)
        context = QVBoxLayout()
        context.setSpacing(2)
        self.deck = QLabel(self)
        self.deck.setObjectName("reviewDeckName")
        self.deck.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Preferred)
        self.deck.setTextFormat(Qt.TextFormat.PlainText)
        context.addWidget(self.deck)
        self.counts = QLabel(self)
        self.counts.setTextFormat(Qt.TextFormat.RichText)
        context.addWidget(self.counts)
        self.row.addLayout(context, 1)

        for name, shortcut, icon, action in (("Edit note", "E", "pencil", edit),
                                             ("More", "M", "ellipsis", more)):
            button = QPushButton(self)
            button.setAccessibleName(name)
            button.setToolTip(f"{name} ({shortcut})")
            button.setIcon(QIcon(str(assets / (icon + ".svg"))))
            button.setIconSize(QSize(16, 16))
            button.setFixedSize(28, 28)
            button.clicked.connect(action)
            self.row.addWidget(button)
        self.end = QPushButton("End session", self)
        self.end.setObjectName("orbitEndSession")
        self.end.setToolTip("Finish studying and see this session’s ratings")
        self.end.clicked.connect(end)
        self.row.addWidget(self.end)

    def update_queue(self, name, counts, show_counts, can_end):
        self.deck_name = name
        self.deck.setToolTip(name)
        self.deck.setAccessibleName(name)
        parts = []
        for count, label, ink in zip(counts, ("new", "learning", "review"),
                                     ("#006da8", "#8b5610", "#247455")):
            color = ink if count else "#69727c"
            parts.append(f"<b style='color:{color}'>{count}</b>&nbsp;{label}")
        self.counts.setText("&nbsp;&nbsp;·&nbsp;&nbsp;".join(parts))
        self.counts.setAccessibleName(", ".join(f"{n} {s}" for n, s in
                                                zip(counts, ("new", "learning", "review"))))
        self.counts.setVisible(show_counts)
        self.end.setVisible(can_end)
        self.fit_header()

    def resizeEvent(self, event):
        super().resizeEvent(event)
        self.fit_header()

    def fit_header(self):
        # Keep the native toolbar on the same 720px reading column as the card and grades.
        width = self.width()
        inset = max(round(min(42, max(10, width * .04))), (width - 720) // 2)
        self.row.setContentsMargins(inset, 7, inset, 7)
        self.row.activate()
        self.deck.setText(QFontMetrics(self.deck.font()).elidedText(
            self.deck_name, Qt.TextElideMode.ElideMiddle, max(1, self.deck.width())))
