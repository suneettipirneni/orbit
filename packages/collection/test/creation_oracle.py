"""Build reference add and copy drafts with Anki's public collection API."""
from anki.models import StockNotetype
from anki.utils import guid64
from editor_fields import previous_notes
from note_creation import templates
from note_editor import note_revision


def creation_fields(col, model):
    guid = previous_notes(col).get(model["id"])
    prior = col.db.scalar("select flds from notes where mid=? and guid=?", model["id"], guid) if guid else None
    values = prior.split("\x1f") if prior is not None else []
    cloze = col.models.cloze_fields(model["id"]) if model["type"] == 1 else ()
    return [editor_field(f, values[i] if f["sticky"] and i < len(values) else "", i in cloze)
            for i, f in enumerate(model["flds"])]


def editor_field(field, html, cloze=False):
    return {"cloze": cloze, "name": field["name"], "html": html, "rtl": bool(field["rtl"]),
            "font": field["font"], "size": field["size"], "description": field["description"],
            "sticky": bool(field["sticky"]), "collapsed": bool(field["collapsed"]), "plainText": bool(field["plainText"])}


def creation_options(col):
    defaults = col.defaults_for_adding(current_review_card=None)
    return {
        "guid": guid64(), "deckId": defaults.deck_id, "modelId": defaults.notetype_id,
        "decks": [{"id": d.id, "name": d.name} for d in col.decks.all_names_and_ids(include_filtered=False)],
        "models": [{"id": m["id"], "name": m["name"], "cloze": m["type"] == 1,
                    "imageOcclusion": m.get("originalStockKind") == StockNotetype.ORIGINAL_STOCK_KIND_IMAGE_OCCLUSION,
                    "fields": creation_fields(col,m),
                    "templates": templates(m)} for m in col.models.all()]
    }


def copy_draft(col, args):
    if "cardId" in args:
        card = col.get_card(args["cardId"])
        note = card.note()
    else:
        note = col.get_note(args["noteId"])
        first_card = col.db.scalar("select id from cards where nid=? order by ord,id limit 1", note.id)
        card = col.get_card(first_card) if first_card else None
    options = creation_options(col)
    if card:
        options["deckId"] = card.current_deck_id()
    options["modelId"] = note.mid
    options["copy"] = {"noteId": note.id, "revision": note_revision(note),
                       "values": list(note.fields), "tags": list(note.tags)}
    return options
