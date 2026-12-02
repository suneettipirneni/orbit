"""Rename and reparent an existing deck branch in one Anki undo step."""
from dataclasses import dataclass
import re
import unicodedata

from anki.collection import OpChanges
from operation_tickets import OperationTickets, current_undo

tickets = OperationTickets("Organize deck")


@dataclass
class Branch:
    deck_id: int
    path: str
    descendants: tuple
    applied: tuple | None = None
    path_after: str = ""
    undo_step: int | None = None
    undone: bool = False


@dataclass
class Result:
    changes: OpChanges
    path: str
    can_undo: bool


def descendants(col, deck_id):
    return tuple(sorted(col.decks.children(deck_id)))


def options(col, deck_id):
    deck = col.decks.get(deck_id, default=False)
    if not deck:
        raise ValueError("This deck no longer exists.")
    path = deck["name"]
    children = descendants(col, deck_id)
    excluded = {deck_id, *(did for _, did in children)}
    parents = [{"id": entry.id, "path": entry.name}
               for entry in col.decks.all_names_and_ids(include_filtered=False)
               if entry.id not in excluded]
    parts = path.split("::")
    parent = col.decks.id_for_name("::".join(parts[:-1])) if len(parts) > 1 else None
    ticket = tickets.issue(col, Branch(deck_id, path, children))
    return {"ticket": ticket, "path": path, "name": parts[-1], "parentId": parent,
            "parents": parents, "descendants": [{"id": did, "path": name} for name, did in children]}


def organize(col, args):
    branch = tickets.get(col, args["ticket"])
    name = unicodedata.normalize("NFC", args["name"].strip())
    if not name or "::" in name or any(ord(ch) < 32 or ord(ch) == 127 for ch in name):
        raise ValueError("Enter a single deck name. Choose its parent separately.")
    name = re.sub(r"^[\s:]+|[\s:]+$", "", name)
    if not name:
        raise ValueError("Enter a deck name.")
    parent_id, parent_path = args["parentId"], args["parentPath"]
    choice = (name, parent_id, parent_path)
    if branch.applied is not None:
        if branch.applied != choice or branch.undone:
            raise ValueError("This change was already applied. Reopen Organize deck.")
        return Result(OpChanges(), branch.path_after, current_undo(col, branch))
    source = col.decks.get(branch.deck_id, default=False)
    if not source or source["name"] != branch.path or descendants(col, branch.deck_id) != branch.descendants:
        raise ValueError("The deck hierarchy changed. Reopen Organize deck.")
    if parent_id is not None:
        parent = col.decks.get(parent_id, default=False)
        if not parent or parent["name"] != parent_path:
            raise ValueError("The destination changed. Choose its current location.")
        if parent["dyn"] or parent_id == branch.deck_id or any(did == parent_id for _, did in branch.descendants):
            raise ValueError("Choose a regular parent deck outside this branch.")
        path = parent_path + "::" + name
    elif parent_path != "":
        raise ValueError("Choose the collection or an existing parent deck.")
    else:
        path = name
    if path == branch.path:
        raise ValueError("Change the deck name or its parent.")
    existing = col.decks.id_for_name(path)
    if existing is not None and existing != branch.deck_id:
        raise ValueError("A deck with this name already exists in that location.")
    previous_step = col.undo_status().last_step
    changes = col.decks.rename(branch.deck_id, path)
    branch.applied = choice
    branch.path_after = col.decks.name(branch.deck_id)
    status = col.undo_status()
    branch.undo_step = status.last_step if status.undo and status.last_step != previous_step else None
    return Result(changes, branch.path_after, current_undo(col, branch))
