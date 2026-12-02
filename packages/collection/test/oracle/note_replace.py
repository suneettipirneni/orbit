"""Bind Anki's field/tag replacement to an explicit set of notes and its own undo step."""
from dataclasses import dataclass
from anki.collection import OpChanges
from anki.utils import ids2str
from card_selection import selected_note_ids
from operation_tickets import OperationTickets, current_undo

tickets = OperationTickets("Find and replace")


@dataclass
class Scope:
    ids: tuple
    fields: set
    choice: tuple | None = None
    count: int = 0
    undo_step: int | None = None
    undone: bool = False


@dataclass
class Result:
    changes: OpChanges
    value: dict


def options(col, args):
    mode, ids = args["mode"], args["ids"]
    if mode == "collection" and not ids:
        notes = col.db.list("select id from notes order by id")
    elif mode in ("notes", "cards") and ids:
        if any(type(i) is not int or i <= 0 for i in ids):
            raise ValueError("Choose existing cards or notes.")
        notes = sorted(set(ids if mode == "notes" else selected_note_ids(col, ids)))
        if mode == "notes" and col.db.scalar(f"select count(*) from notes where id in {ids2str(notes)}") != len(notes):
            raise ValueError("The selection changed. Select the notes again.")
    else:
        raise ValueError("Choose a selection or the entire collection.")
    fields = list(col.field_names_for_note_ids(notes)) if notes else []
    return {"ticket": tickets.issue(col, Scope(tuple(notes), set(fields))),
            "notes": len(notes), "fields": fields}


def apply(col, args):
    scope = tickets.get(col, args["ticket"])
    target, field = args["target"], args["field"]
    if target not in ("allFields", "field", "tags") or (target == "field" and field not in scope.fields):
        raise ValueError("Choose a field from these notes.")
    if not args["search"] or not scope.ids:
        raise ValueError("Enter text to find and choose at least one note.")
    kwargs = {key: args[key] for key in ("search", "replacement", "regex")}
    kwargs["match_case"] = args["matchCase"]
    choice = (target, field, *kwargs.values())
    if scope.choice is not None:
        if scope.choice != choice or scope.undone:
            raise ValueError("Reopen Find and replace for another edit.")
        return Result(OpChanges(), {"count": scope.count, "canUndo": current_undo(col, scope)})
    count = col.db.scalar(f"select count(*) from notes where id in {ids2str(scope.ids)}")
    if count != len(scope.ids):
        raise ValueError("Some notes no longer exist. Reopen Find and replace.")
    previous = col.undo_status().last_step
    if target == "tags":
        result = col.tags.find_and_replace(note_ids=scope.ids, **kwargs)
    else:
        result = col.find_and_replace(note_ids=scope.ids, field_name=field if target=="field" else None, **kwargs)
    scope.choice = choice
    scope.count = result.count
    step = col.undo_status().last_step
    scope.undo_step = step if result.count and step != previous else None
    return Result(result.changes, {"count": result.count, "canUndo": current_undo(col, scope)})
