"""Confirm a pending desktop operation in the active Orbit workspace."""
from uuid import uuid4


class WorkspacePrompts:
    def __init__(self, changed):
        self.changed = changed
        self.pending = {}

    def ask(self, title, message, action, resolve, **details):
        ticket = uuid4().hex
        self.pending[ticket] = (dict(ticket=ticket, title=title, message=message, action=action, **details), resolve)
        self.changed()
        return ticket

    def finish(self, ticket):
        self.pending.pop(ticket, None)
        self.changed()

    def update_transfer(self, ticket, state):
        if item := self.pending.get(ticket):
            data, _ = item
            if data["transfer"] != state:
                data["transfer"] = state
                self.changed()

    def current(self):
        # A running transfer owns the collection. Resume older confirmations
        # after its worker has returned and the collection is available again.
        for data, _ in self.pending.values():
            if "transfer" in data:
                return data
        first = next(iter(self.pending.values()), None)
        return first[0] if first else None

    def answer(self, ticket, accepted, options=None, direction=None):
        if not self.current() or self.current()["ticket"] != ticket:
            raise ValueError("This confirmation has expired.")
        data, resolve = self.pending[ticket]
        if data.get("fullSync") and accepted and direction not in data["fullSync"]["directions"]:
            raise ValueError("Choose an available sync direction.")
        if direction is not None and (not data.get("fullSync") or not accepted):
            raise ValueError("This prompt does not accept a sync direction.")
        if data.get("transfer"):
            if accepted:
                resolve(True)
            return
        if data.get("working"):
            raise ValueError("The import is already running.")
        if accepted and data.get("importFile"):
            if "packageOptions" in data and options is None:
                raise ValueError("Choose import options first.")
            data["working"] = True
            self.changed()
            try:
                resolve(options if "packageOptions" in data else True)
            except Exception:
                data["working"] = False
                self.changed()
                raise
            return
        self.pending.pop(ticket)
        try:
            resolve(direction if accepted and data.get("fullSync") else accepted)
        finally:
            self.changed()

    def cancel_all(self, *_):
        pending, self.pending = self.pending, {}
        for data, resolve in pending.values():
            if not data.get("working"):
                resolve(False)
