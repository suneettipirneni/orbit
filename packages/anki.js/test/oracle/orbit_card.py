"""Render with the collection's note types, native filters and Anki review conventions."""
import sys
from types import SimpleNamespace

from anki.collection import Card, Config
from anki.sound import SoundOrVideoTag, strip_av_refs
from aqt import gui_hooks
from aqt.reviewer import Reviewer
from aqt.sound import av_refs_to_play_icons
from orbit_stock_face import study_presentation


class _TypedAnswer(Reviewer):
    """The upstream review filters only need the card, collection and typed text.

    Avoid constructing a desktop reviewer here. Its constructor owns Qt windows,
    scheduling state and global event hooks irrelevant to render/preview.
    """
    def __init__(self, card, typed_answer):
        self.mw = SimpleNamespace(col=card.col)
        self.card = card
        self.typedAnswer = typed_answer


def typed_preview(card, question, answer):
    """Resolve type-answer slots without grading the card or running its JavaScript."""
    reviewer = _TypedAnswer(card, "")
    return reviewer.typeAnsQuestionFilter(question), reviewer.typeAnsAnswerFilter(answer)


def _audio(tag):
    if isinstance(tag, SoundOrVideoTag):
        return {"kind": "file", "filename": tag.filename}
    return {"kind": "tts", "text": tag.field_text, "lang": tag.lang,
            "voices": tag.voices, "speed": tag.speed, "args": tag.other_args}


def render_card_side(card: Card, side: str, typed_answer: str = "", night: bool = False):
    if side not in ("question", "answer"):
        raise ValueError("Side must be question or answer.")

    def prepare(html):
        text = card.col.media.escape_media_filenames(html)
        if card.col.get_config_bool(Config.Bool.HIDE_AUDIO_PLAY_BUTTONS):
            return strip_av_refs(text)
        return av_refs_to_play_icons(text)

    typing = _TypedAnswer(card, typed_answer)
    # The front establishes the expected field/cloze before the answer is compared.
    question = typing.typeAnsQuestionFilter(prepare(card.question()))
    html = question if side == "question" else typing.typeAnsAnswerFilter(prepare(card.answer()))
    context = "reviewQuestion" if side == "question" else "reviewAnswer"
    html = gui_hooks.card_will_show(html, card, context)
    platform = {"darwin": "isMac", "win32": "isWin"}.get(sys.platform, "isLin")
    classes = f"card card{card.ord + 1} {platform}"
    if night:
        classes += " nightMode night_mode"
    return {
        "cardId": card.id, "side": side, "html": html,
        "bodyClass": classes, "night": night, "autoplay": card.autoplay(),
        "stock": study_presentation(card, side, html),
        "replayQuestionOnAnswer": card.replay_question_audio_on_answer_side(),
        "audio": {"question": [_audio(t) for t in card.question_av_tags()],
                  "answer": [_audio(t) for t in card.answer_av_tags()] if side == "answer" else []},
    }
