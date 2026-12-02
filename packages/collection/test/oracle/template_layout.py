"""Read, preview and update existing card layouts without changing the note draft."""
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
from anki.collection import OpChanges, StripHtmlMode
from anki.errors import CardTypeError
from note_creation import templates
from template_structure import check_removals, revised_templates


def model_for(col, model_id):
    model = col.models.get(model_id)
    if not model:
        raise ValueError("This note type is no longer in the collection.")
    return model


# Anki treats SQL without a SELECT prefix as a write and clears collection undo.
_RECORDS = (Path(__file__).resolve().parents[3] / "anki-renderer/src/node/template/note-type-records.sql").read_text()

def revision(col, model):
    digest = sha256(col.path.encode() + b"\0")
    for record in col.db.list(_RECORDS, model["id"]):
        digest.update(record.encode() + b"\n")
    return digest.hexdigest()


def apply_sources(col, args):
    original = model_for(col, args["modelId"])
    if revision(col, original) != args["revision"]:
        raise ValueError("This note type changed. Reopen the template editor to load its latest version.")
    model = deepcopy(original)
    model["css"] = args["css"]
    model["tmpls"] = revised_templates(col, original, args)
    return model


def save_layout(col, args):
    current = model_for(col, args["modelId"])
    if args.get("templateOrder") is None and current["css"] == args["css"] and templates(current) == args["templates"]:
        return OpChanges()
    try:
        draft = apply_sources(col, args)
        check_removals(col, current, args)
        return col.models.update_dict(draft)
    except CardTypeError as exc:
        message = col._backend.strip_html(text=str(exc).replace("<br>", " "), mode=StripHtmlMode.NORMAL)
        raise ValueError(message) from exc


def preview_layout(col, args):
    from orbit_card import render_card_side
    model = apply_sources(col, args)
    index = args["index"]
    if not 0 <= index < len(model["tmpls"]):
        raise ValueError("Choose a card type in this note type.")
    if len(args["values"]) != len(model["flds"]):
        raise ValueError("The note fields have changed. Reopen the note editor.")
    note = col.get_note(args["noteId"]) if args.get("noteId") else col.new_note(model)
    if note.mid != model["id"]:
        raise ValueError("The note type changed.")
    note.fields = args["values"]
    note.set_tags_from_str(args["tags"])
    ordinal = index
    deletions = sorted(set(note.cloze_numbers_in_fields())) if model["type"] == 1 else []
    if deletions:
        requested = args["ordinal"] + 1
        ordinal = (requested if requested in deletions else deletions[0]) - 1
    card = note.ephemeral_card(ordinal, custom_note_type=model, custom_template=model["tmpls"][index],
                               fill_empty=not any(args["values"]))
    face = render_card_side(card, args["side"], args.get("typedAnswer", ""))
    face["autoplay"] = False
    face["deletions"] = deletions
    face["ordinal"] = ordinal
    return face
