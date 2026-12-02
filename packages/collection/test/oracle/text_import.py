"""Apply a mapped batch as one undoable change."""
from anki.errors import NotFoundError


def apply_mapped_notes(col, path, type_id, fields, deck_id, log_path):
    result = None

    def apply():
        nonlocal result
        if deck_id is not None and not col.decks.get_legacy(deck_id):
            raise ValueError("The selected deck no longer exists.")
        if type_id is not None:
            # Fetch directly from the backend; a cached legacy model may predate the preview.
            try:
                actual = list(col._backend.get_field_names(type_id))
            except NotFoundError:
                actual = None
            if not actual or actual != fields:
                raise ValueError("The note type changed. Choose the file again.")
        result = col.import_json_file(str(path))

    col.db.transact(apply)
    try:
        with open(log_path, "wb") as receipt:
            receipt.write(result.log.SerializeToString())
        saved = True
    except OSError:
        saved = False
    return result.changes, {"found": result.log.found_notes, "detailsSaved": saved}


RESULT_GROUPS = {
    "new": "Added", "updated": "Updated", "duplicate": "Unchanged",
    "first_field_match": "First field matched", "conflicting": "Conflicting",
    "missing_notetype": "Missing note type", "missing_deck": "Missing deck",
    "empty_first_field": "Empty first field",
}


def result_rows(log, group, offset):
    if group not in RESULT_GROUPS or offset < 0:
        raise ValueError("Unknown import result page.")
    entries = getattr(log, group)
    return [list(note.fields) for note in entries[offset:offset + 20]]


def report(log):
    groups = [
        {"key": key, "label": label, "count": len(getattr(log, key)), "examples": result_rows(log, key, 0)}
        for key, label in RESULT_GROUPS.items() if getattr(log, key)
    ]
    return {"found": log.found_notes, "groups": groups}
