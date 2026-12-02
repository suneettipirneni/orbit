"""Capture the note content and card state behind a browser selection."""
from hashlib import sha256
from anki.utils import ids2str
from card_selection import selected_note_ids


def resolve(col, mode, ids):
    if mode not in ("notes", "cards") or not ids or any(type(i) is not int or i <= 0 for i in ids):
        raise ValueError("Select cards or notes.")
    return selected_note_ids(col, ids) if mode == "cards" else list(dict.fromkeys(ids))


def contents(col, ids):
    clause = ids2str(ids)
    notes = col.db.all(f"select id, guid, mid, tags, flds, sfld from notes where id in {clause} order by id")
    if len(notes) != len(ids):
        raise ValueError("Some selected notes no longer exist. Select the notes again.")
    cards = col.db.all(f"select id,nid,did,ord,type,queue,due,ivl,reps,lapses,odid,odue,left,factor,data,flags "
                       f"from cards where nid in {clause} order by id")
    return notes, cards


def fingerprint(notes, cards):
    return sha256(repr((notes, cards)).encode()).digest()
