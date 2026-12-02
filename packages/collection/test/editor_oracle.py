"""Reference editor payloads built using Anki’s public model API."""
from creation_oracle import editor_field
from note_editor import note_revision
from anki.collection import Collection
from field_schema import settings
from note_creation import templates
from template_layout import model_for, revision


def card_counts(col, model):
    counts = dict(col.db.all("select c.ord, count(*) from cards c join notes n on n.id=c.nid "
                             "where n.mid=? group by c.ord", model["id"]))
    if model["type"]:
        return [sum(counts.values())]
    return [counts.get(i, 0) for i in range(len(model["tmpls"]))]


def definition(col, model_id):
    model = model_for(col, model_id)
    return {"modelId": model_id, "name": model["name"], "revision": revision(col, model),
            "sortIndex": model["sortf"], "notes": col.models.use_count(model),
            "defaults": settings(col.models.new_field("Field")),
            "fields": [{"name": f["name"], "required": bool(f["preventDeletion"]),
                        "source": i, **settings(f)} for i, f in enumerate(model["flds"])]}


def layout(col, model_id):
    model = model_for(col, model_id)
    count = col.db.scalar("select count(*) from notes where mid=?", model_id)
    return {"revision": revision(col, model), "css": model["css"], "templates": templates(model),
            "fields": [f["name"] for f in model["flds"]], "notes": count, "cloze": bool(model["type"]),
            "cardCounts": card_counts(col, model)}


def editable_note(col: Collection, card_id=None, *, note_id=None):
    if card_id is not None:
        card = col.get_card(card_id)
        note = card.note()
        deck = col.decks.name(card.did)
    else:
        note = col.get_note(note_id)
        cards = note.cards()
        deck = ", ".join(sorted({col.decks.name(c.did) for c in cards})) or "No cards"
        card = cards[0] if cards else None
    model = note.note_type()
    cloze = col.models.cloze_fields(note.mid) if model["type"] == 1 else ()
    return {
        "id": note.id, "revision": note_revision(note),
        "modelId": model["id"], "ordinal": card.ord if card else 0,
        "deck": deck, "cardId": card.id if card else None, "noteType": model["name"],
        "templates": templates(model), "cloze": model["type"] == 1, "cardCount": len(note.card_ids()),
        "fields": [editor_field(field,note[field["name"]], i in cloze)
                   for i, field in enumerate(model["flds"])],
        "tags": note.tags,
    }
