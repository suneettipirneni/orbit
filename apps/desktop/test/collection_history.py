"""Expose the open Anki collection's undo stack to the Electron menu."""
from aqt import gui_hooks
from aqt.operations import CollectionOp
from aqt.undo import UndoActionsInfo

from operation_tickets import OperationTickets


class CollectionHistory:
    def __init__(self, mw, publish):
        self.mw = mw
        self.publish = publish
        self.tickets = OperationTickets("collection history")
        gui_hooks.undo_state_did_change.append(self.update)
        gui_hooks.profile_will_close.append(self.clear)
        gui_hooks.collection_did_load.append(self.loaded)

    def clear(self):
        self.tickets = OperationTickets("collection history")
        self.publish(None)

    def loaded(self, *_):
        self.clear()
        self.update()

    def update(self, *_):
        col = self.mw.col
        if not col:
            self.clear()
            return
        status = col.undo_status()
        labels = UndoActionsInfo.from_undo_status(status)
        self.publish({
            "ticket": self.tickets.issue(col, status),
            "undo": labels.undo_text if labels.can_undo else None,
            "redo": labels.redo_text if labels.can_redo else None,
        })

    def apply(self, args, reply):
        direction = args["direction"]

        def change(col):
            status = self.tickets.get(col, args["ticket"])
            if col.undo_status() != status:
                raise ValueError("Collection history changed. Choose the current menu action.")
            if direction == "undo" and status.undo:
                return col.undo()
            if direction == "redo" and status.redo:
                return col.redo()
            raise ValueError("No collection change is available for this action.")

        def done(result):
            if direction == "undo":
                gui_hooks.state_did_undo(result)
            reply()

        def failed(error):
            self.update()
            reply(error=error)

        CollectionOp(self.mw, change).success(done).failure(failed).run_in_background()
