"""Resolve all selected cards before an undoable collection operation starts."""
from anki.utils import ids2str


def selected_cards(col, card_ids):
    if not card_ids or any(type(cid) is not int or cid <= 0 for cid in card_ids):
        raise ValueError("Select cards to change.")
    ids = set(card_ids)
    rows = col.db.all(f"select id, queue from cards where id in {ids2str(ids)}")
    if len(rows) != len(ids):
        raise ValueError("Some selected cards no longer exist. Clear the selection and try again.")
    return dict(rows)


def selected_note_ids(col, card_ids):
    ids = selected_cards(col, card_ids)
    return col.db.list(f"select distinct nid from cards where id in {ids2str(ids)}")
