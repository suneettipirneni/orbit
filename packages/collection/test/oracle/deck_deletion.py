"""Preview deck removal using cards' home decks and let Anki perform the undoable change."""
from dataclasses import dataclass
from hashlib import sha256
from struct import Struct

from anki.collection import OpChanges
from anki.utils import ids2str
from operation_tickets import OperationTickets, current_undo

tickets = OperationTickets("Delete deck")


@dataclass
class Selection:
    deck_id: int
    snapshot: bytes
    undo_step: int | None = None
    undone: bool = False
    remaining_snapshot: bytes | None = None


@dataclass
class Result:
    changes: OpChanges
    can_undo: bool


def impact(col, deck_id):
    root = col.decks.get(deck_id, default=False)
    if not root:
        raise ValueError("This deck no longer exists.")
    branch = [(root["name"], deck_id), *sorted(col.decks.children(deck_id))]
    ids = {did for _, did in branch}
    clause = ids2str(ids)
    # Include siblings in other decks: Anki deletes a note only with its last card.
    rows = col.db.all(f"""select id, nid, did, odid from cards where nid in
        (select nid from cards where did in {clause} or odid in {clause}) order by id""")
    removed_notes, surviving_notes = set(), set()
    deleted = returned = lent = 0
    digest = sha256(repr(branch).encode())
    card_key = Struct(">4q")
    for cid, nid, did, odid in rows:
        digest.update(card_key.pack(cid, nid, did, odid))
        if (odid or did) in ids:
            removed_notes.add(nid)
            deleted += 1
            if did not in ids:
                lent += 1
        else:
            surviving_notes.add(nid)
            if did in ids:
                returned += 1
    scope = {"path": root["name"], "subdecks": [name for name, _ in branch[1:]],
             "deletedCards": deleted, "deletedNotes": len(removed_notes - surviving_notes),
             "returnedCards": returned, "lentCards": lent, "filtered": bool(root["dyn"]), "resetsDefault": 1 in ids}
    return scope, digest.digest()


def preview(col, deck_id):
    scope, snapshot = impact(col, deck_id)
    return {**scope, "ticket": tickets.issue(col, Selection(deck_id, snapshot))}


def remove(col, ticket):
    selection = tickets.get(col, ticket)
    if selection.undone:
        raise ValueError("Deletion was undone. Review the deck again.")
    if selection.undo_step is not None:
        if not current_undo(col, selection) and col.decks.get(selection.deck_id, default=False):
            if impact(col, selection.deck_id)[1] != selection.remaining_snapshot:
                raise ValueError("This deck was restored or changed. Review the deck again.")
        return Result(OpChanges(), current_undo(col, selection))
    _, snapshot = impact(col, selection.deck_id)
    if snapshot != selection.snapshot:
        raise ValueError("This deck or its cards changed. Reopen Delete deck to review the current counts.")
    result = col.decks.remove([selection.deck_id])
    selection.undo_step = col.undo_status().last_step
    if selection.deck_id == 1:
        selection.remaining_snapshot = impact(col, 1)[1]
    return Result(result.changes, current_undo(col, selection))
