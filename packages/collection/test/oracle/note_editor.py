"""Update the note shared by a card's sibling templates."""
import hashlib
import json

from anki.collection import Collection


def note_revision(note):
    content = [note.guid, note.mid, note.items(), sorted(note.tags)]
    encoded = json.dumps(content, ensure_ascii=False, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def save_note(col: Collection, note_id: int, revision: str, fields: list[str], tags: str):
    note = col.get_note(note_id)
    if note_revision(note) != revision:
        raise ValueError("This note changed in the collection. Reopen it to edit the latest version.")
    if len(fields) != len(note.fields) or not all(isinstance(value, str) for value in fields):
        raise ValueError("The fields do not match this note type.")
    if any("\x1f" in field or "\x00" in field for field in fields):
        raise ValueError("A field contains an unsupported control character.")
    note.fields = fields
    note.set_tags_from_str(tags)
    return col.update_note(note)
