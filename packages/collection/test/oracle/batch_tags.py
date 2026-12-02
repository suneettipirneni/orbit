"""Edit the distinct notes behind an explicit card selection using Anki's tag operations."""
from dataclasses import dataclass

from anki.collection import OpChanges
from operation_tickets import OperationTickets

from anki.tags import MARKED_TAG
from anki.utils import ids2str
from card_selection import selected_note_ids


tickets = OperationTickets("Edit tags")


@dataclass
class TagUndo:
    undo_step: int
    undone: bool = False


@dataclass
class TagChange:
    changes: OpChanges
    count: int
    ticket: str | None

    def response(self):
        return {"changed": self.count, **({"undoTicket": self.ticket} if self.ticket else {})}


def resolve_notes(col, cardIds=None, noteIds=None):
    if cardIds is not None and noteIds is None:
        return selected_note_ids(col, cardIds)
    if cardIds is not None or not noteIds or any(type(nid) is not int or nid <= 0 for nid in noteIds):
        raise ValueError("Select notes or cards to edit tags.")
    ids = set(noteIds)
    if col.db.scalar(f"select count(*) from notes where id in {ids2str(ids)}") != len(ids):
        raise ValueError("Some selected notes no longer exist. Select the notes again.")
    return list(ids)


def change_tags(col, args):
    note_ids = resolve_notes(col, args.get("cardIds"), args.get("noteIds"))
    tags = args["tags"]
    if not isinstance(tags, str) or not tags.strip() or "\x00" in tags:
        raise ValueError("Enter at least one tag.")
    tags = " ".join(tags.split())
    previous = col.undo_status().last_step
    if args["mode"] == "add":
        result = col.tags.bulk_add(note_ids, tags)
    elif args["mode"] == "remove":
        result = col.tags.bulk_remove(note_ids, tags)
    else:
        raise ValueError("Choose Add or Remove.")
    return record_change(col, previous, result)


def set_marked(col, args):
    if type(args.get("marked")) is not bool:
        raise ValueError("Choose whether to mark the selected notes.")
    ids = resolve_notes(col, args.get("cardIds"), args.get("noteIds"))
    previous = col.undo_status().last_step
    if args["marked"]:
        result = col.tags.bulk_add(ids, MARKED_TAG)
    else:
        # Removing a tag subtree would also remove unrelated marked::topic tags.
        result = col.tags.find_and_replace(ids, f"^{MARKED_TAG}$", "", regex=True, match_case=False)
    return record_change(col, previous, result)


def record_change(col, previous, result):
    step = col.undo_status().last_step
    ticket = tickets.issue(col, TagUndo(step)) if result.count and step != previous else None
    return TagChange(result.changes, result.count, ticket)
