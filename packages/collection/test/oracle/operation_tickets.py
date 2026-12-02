"""Keep previewed changes and their undo steps local to an open collection."""
from collections import OrderedDict
from uuid import uuid4
from weakref import WeakKeyDictionary

from anki.collection import OpChanges


class OperationTickets:
    def __init__(self, label):
        self.label = label
        self.collections = WeakKeyDictionary()

    def issue(self, col, selection):
        cache = self.collections.setdefault(col, OrderedDict())
        ticket = uuid4().hex
        cache[ticket] = selection
        if len(cache) > 32:
            cache.popitem(last=False)
        return ticket

    def get(self, col, ticket):
        batch = self.collections.get(col, {}).get(ticket)
        if batch is None:
            raise ValueError(f"Reopen {self.label} for the current collection.")
        return batch

    def undo(self, col, ticket):
        batch = self.get(col, ticket)
        if batch.undone:
            return OpChanges()
        if not current_undo(col, batch):
            raise ValueError("The collection has a newer undo step.")
        changes = col.undo().changes
        batch.undone = True
        return changes


def current_undo(col, batch):
    status = col.undo_status()
    return bool(status.undo and not batch.undone and batch.undo_step == status.last_step)
