from aqt.qt import QLabel, QHBoxLayout, QSizePolicy, Qt, QWidget
from aqt.browser.previewer import MultiCardPreviewer


class CardPreview(MultiCardPreviewer):
    """A nonmodal front/back preview bound to the selected card."""
    def __init__(self, mw, card, on_close):
        self.selected_card = card
        super().__init__(None, mw, on_close)

    def card(self):
        return self.selected_card

    def card_changed(self):
        return False

    def _create_gui(self):
        super()._create_gui()
        card = self.selected_card
        deck = self.mw.col.decks.name(card.current_deck_id())
        self.setWindowTitle(deck + " — Preview")
        bar = QWidget(self)
        bar.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Fixed)
        bar.setStyleSheet("background: white; color: #20252a;")
        layout = QHBoxLayout(bar)
        layout.setContentsMargins(16, 10, 16, 10)
        for text in (deck, card.note_type()["name"], card.template()["name"]):
            label = QLabel()
            label.setTextFormat(Qt.TextFormat.PlainText)
            label.setText(text)
            layout.addWidget(label)
        layout.addStretch()
        self.face = QLabel()
        self.face.setStyleSheet("color: #075e87; background: #e8f5fe; border-radius: 4px; padding: 3px 8px;")
        layout.addWidget(self.face)
        self.vbox.insertWidget(0, bar)
        self._prev.setText("Show front")
        self._next.setText("Show back")

    def _render_scheduled(self):
        super()._render_scheduled()
        self._updateButtons()
        if self._open:
            front = self._state == "question"
            self.face.setText("Front" if front else "Back")
            self._replay.setVisible(bool(self.selected_card.question_av_tags() if front else self.selected_card.answer_av_tags()))
