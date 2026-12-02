"""Inspect an existing note using the same first-field search as Anki's editor."""
from anki.collection import SearchNode
from card_browser import card_meta, note_fields
from browser_oracle import due_fields


def editor_duplicates(col, args):
    model_id = args["modelId"]
    if not col.models.get(model_id):
        raise ValueError("This note type no longer exists.")
    query = col.build_search_string(SearchNode(
        dupe=SearchNode.Dupe(notetype_id=model_id, first_field=args["firstField"])
    ))
    matches = [nid for nid in col.find_notes(query, order="n.id")
               if nid != args.get("noteId")]
    if not matches:
        return {"total": 0, "index": 0, "match": None}
    index = min(args["index"], len(matches) - 1)
    note = col.get_note(matches[index])
    fields = note_fields(col, note)
    decks = sorted({col.decks.name(card.odid or card.did) for card in note.cards()})
    return {"total": len(matches), "index": index, "match": {
        "id": note.id, "decks": decks, **fields,
    }}


def note_details(col, note_id):
    note = col.get_note(note_id)
    return {**note_fields(col, note), "cards": [card_meta(col, card) for card in sorted(note.cards(), key=lambda c: c.ord)]}


def card_fields(col, card_id):
    note = col.get_card(card_id).note()
    return {**note_fields(col, note), **due_fields(col._backend.card_stats(card_id))}
