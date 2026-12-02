"""Open Anki's mask editor with an independent draft of the source note."""
import aqt
from anki.models import StockNotetype
from note_editor import note_revision


def open_copy(mw, args, reply):
    existing = aqt.dialogs._dialogs["AddCards"][1]
    if not existing:
        load_copy(mw, args)
        reply()
        return

    def after_flush():
        try:
            draft = existing.editor.note
            if draft and (any(draft.fields) or draft.tags):
                existing.show()
                existing.raise_()
                existing.activateWindow()
                raise ValueError("Finish the open Anki note draft, then open this copy.")
            load_copy(mw, args)
            reply()
        except Exception as error:
            reply(error=error)

    existing.editor.call_after_note_saved(after_flush)


def load_copy(mw, args):
    note = mw.col.get_note(args["noteId"])
    if note_revision(note) != args["revision"]:
        raise ValueError("The source note changed. Reopen Create copy.")
    if note.note_type().get("originalStockKind") != StockNotetype.ORIGINAL_STOCK_KIND_IMAGE_OCCLUSION:
        raise ValueError("Choose an image occlusion note.")
    deck = mw.col.decks.get(args["deckId"], default=False)
    if not deck or deck["dyn"]:
        raise ValueError("Choose an existing regular deck.")
    editor = aqt.dialogs.open("AddCards", mw)
    editor.set_note(note, deck["id"])
