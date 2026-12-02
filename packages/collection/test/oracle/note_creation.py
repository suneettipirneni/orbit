"""Create drafts from the collection's current note types and delegate card generation to Anki."""
from dataclasses import dataclass
from anki.collection import OpChanges
from anki.models import StockNotetype
from anki.notes import NoteFieldsCheckResult
from anki.utils import guid64
from editor_fields import remember


def templates(model):
    return [{"name": t["name"], "front": t["qfmt"], "back": t["afmt"]} for t in model["tmpls"]]


def create_note(col, args):
    model = col.models.get(args["modelId"])
    deck = col.decks.get(args["deckId"], default=False)
    if not model or not deck or deck["dyn"]:
        raise ValueError("Choose an existing note type and regular deck.")
    if model.get("originalStockKind") == StockNotetype.ORIGINAL_STOCK_KIND_IMAGE_OCCLUSION:
        raise ValueError("Use Anki’s image occlusion editor to draw masks.")
    fields = args["fields"]
    if [f["name"] for f in model["flds"]] != args["names"] or len(fields) != len(args["names"]):
        raise ValueError("This note type changed. Reopen the editor to reload its fields.")
    if any("\x1f" in f or "\x00" in f for f in fields):
        raise ValueError("A field contains an unsupported control character.")
    note = col.new_note(model)
    note.guid = args["guid"]
    note.fields = fields
    note.set_tags_from_str(args["tags"])
    existing = col.db.scalar("select id from notes where guid=?", note.guid)
    if existing:
        prior = col.get_note(existing)
        if prior.mid == note.mid and prior.fields == fields and sorted(t.casefold() for t in prior.tags) == sorted(set(t.casefold() for t in note.tags)):
            return OpChanges()
        raise ValueError("This draft was already saved with different content.")
    check = note.fields_check()
    if check == NoteFieldsCheckResult.EMPTY:
        raise ValueError("Fill in the first field before adding the note.")
    if check not in (NoteFieldsCheckResult.NORMAL, NoteFieldsCheckResult.DUPLICATE):
        raise ValueError("Check the cloze deletions and the fields used by the card template.")
    result = col.add_note(note, deck["id"]).changes
    remember(col,note)
    return result


@dataclass
class NextDraft:
    changes: OpChanges
    value: dict


def create_next_note(col, args):
    changes = create_note(col, args)
    note = col.get_note(col.db.scalar("select id from notes where guid=?", args["guid"]))
    fields = note.note_type()["flds"]
    return NextDraft(changes, {
        "guid": guid64(),
        "values": [value if field["sticky"] else "" for value, field in zip(note.fields, fields)],
        "tags": note.tags,
    })
