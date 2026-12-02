from pathlib import Path

import aqt
from aqt.qt import QColor, QImage
from qt_workflow import button, fill_field, input_value, run, visible


def native_ready(editor, expression):
    results = []
    def poll():
        editor.web.evalWithCallback(expression, results.append)
        return any(results)
    return poll


def exercise(window, base):
    yield visible("Study queue")
    col = aqt.mw.col
    col.add_image_occlusion_notetype()
    model = col.models.by_name("Image Occlusion")
    deck = col.decks.id("Astronomy")
    image = QImage(160, 120, QImage.Format.Format_RGB32)
    image.fill(QColor("steelblue"))
    assert image.save(str(Path(col.media.dir()) / "sky.png"))
    source = col.new_note(model)
    source["Occlusion"] = "{{c1::image-occlusion:rect:left=.1:top=.1:width=.4:height=.5:oi=1}}"
    source["Image"] = '<img src="sky.png">'
    source["Header"] = "Identify the masked region"
    source.tags = ["atlas"]
    col.add_note(source, deck)
    original_card = source.card_ids()[0]
    yield button("Card browser")
    yield """(()=>{const item=document.querySelector('.card-grid tbody th button');
      item?.click();return !!item})()"""
    yield button("Create copy of note")
    yield visible("Copy image occlusion note")
    source["Header"] = "Identify the star"
    col.update_note(source)
    yield button("Open Anki editor")
    yield visible("The source note changed.")
    yield button("Cancel")
    yield button("Create copy of note")
    yield visible("Copy image occlusion note")

    source_type = str(model["id"])
    handoff_type = '.occlusion-handoff label:last-child [data-slot=select-trigger]'
    basic = col.models.by_name("Basic")
    yield input_value(handoff_type, str(basic["id"]))
    yield fill_field(0, "Unsaved field in the other draft")
    yield input_value('.note-form [data-slot=select-trigger][aria-label="Note type"]', source_type)
    yield visible("Copy image occlusion note")
    add = aqt.dialogs.open("AddCards", aqt.mw)
    yield native_ready(add.editor, "typeof saveNow === 'function'")
    unsaved = col.new_note(basic)
    unsaved.tags = ["unfinished"]
    add.setAndFocusNote(unsaved)
    yield button("Open Anki editor")
    yield visible("Finish the open Anki note draft")
    assert add.editor.note.tags == ["unfinished"]
    assert col.note_count() == 1
    add._close()
    yield button("Open Anki editor")
    yield lambda: aqt.dialogs._dialogs["AddCards"][1] is not None
    add = aqt.dialogs._dialogs["AddCards"][1]
    draft = add.editor.note
    assert draft.id == 0 and draft.guid != source.guid
    assert draft.fields == source.fields and draft.tags == source.tags
    assert add.deck_chooser.selected_deck_id == deck and col.note_count() == 1
    yield native_ready(add.editor, "Boolean(document.querySelector('canvas.upper-canvas')?.width)")
    add.add_current_note()
    yield lambda: len(add.history) == 1
    copied = col.get_note(add.history[0])
    assert copied.id != source.id and copied.guid != source.guid
    assert copied["Header"] == source["Header"] and copied.tags == source.tags
    assert "sky.png" in copied["Image"] and "image-occlusion:rect:" in copied["Occlusion"]
    assert len(copied.card_ids()) == 1
    card = copied.cards()[0]
    assert card.id != original_card and card.did == deck and (card.type, card.reps) == (0, 0)
    assert col.get_note(source.id).fields == source.fields and source.card_ids() == [original_card]
    add._close()
    yield input_value(handoff_type, str(basic["id"]))
    yield visible("Unsaved field in the other draft")
    yield button("Cancel")
    yield button("Discard changes")
    print("Verified copied masks, new card, stale source and protected native draft.", flush=True)


run(exercise)
