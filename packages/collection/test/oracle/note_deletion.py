"""Preview the exact notes and sibling cards removed by Anki's Delete Notes command."""
from collections import Counter
from dataclasses import dataclass

from anki.collection import OpChanges

from note_snapshot import contents, fingerprint, resolve
from note_browser import note_title
from operation_tickets import OperationTickets, current_undo

tickets = OperationTickets("Delete notes")


@dataclass
class DeleteResult:
    changes: OpChanges
    can_undo: bool


@dataclass
class Selection:
    note_ids: list
    snapshot: bytes
    undo_step: int | None = None
    undone: bool = False


def preview(col, mode, ids):
    note_ids = resolve(col, mode, ids)
    notes, cards = contents(col, note_ids)
    counts = Counter(card[1] for card in cards)
    sample = []
    for nid, *_ in notes[:12]:
        note = col.get_note(nid)
        model = note.note_type()
        sample.append({"id": nid, "title": note_title(col, note, model),
                       "type": model["name"], "cards": counts[nid]})
    ticket = tickets.issue(col, Selection(note_ids, fingerprint(notes, cards)))
    return {
        "ticket": ticket,
        "notes": len(notes),
        "cards": len(cards),
        "siblings": len(cards) - len(set(ids)) if mode == "cards" else 0,
        "sample": sample,
    }


def remove(col, ticket):
    selection = tickets.get(col, ticket)
    if selection.undone:
        raise ValueError("Deletion was undone. Review the selection again.")
    if selection.undo_step is not None:
        return DeleteResult(OpChanges(), current_undo(col, selection))
    if fingerprint(*contents(col, selection.note_ids)) != selection.snapshot:
        raise ValueError("The notes or their cards changed. Reopen Delete notes to review them.")
    result = col.remove_notes(selection.note_ids)
    selection.undo_step = col.undo_status().last_step
    return DeleteResult(result.changes, current_undo(col, selection))
