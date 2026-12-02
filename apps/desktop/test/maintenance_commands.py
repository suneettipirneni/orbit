from pathlib import Path
from aqt import gui_hooks
from aqt.operations import QueryOp, on_op_finished
import empty_card_cleanup
from collection_checks import media_report, repair_database, trash_unused


def dispatch_check(mw, command, args, reply):
    current = mw.col
    folder = Path(mw.pm.backupFolder())
    is_media = command in ("mediaCheck", "trashUnused", "restoreMediaTrash")
    if is_media:
        gui_hooks.media_check_will_start()

    def run(col):
        if col is not current:
            raise ValueError("The active profile changed. Run the check again.")
        if is_media:
            if command == "trashUnused":
                trash_unused(col, args["ids"])
            elif command == "restoreMediaTrash":
                col.media.restore_trash()
            checked = col.media.check()
            return checked, media_report(col, checked)
        if command == "deleteEmptyCards":
            return empty_card_cleanup.remove(col, args["ticket"], args["keepNotes"])
        if command == "undoEmptyCardCleanup":
            return empty_card_cleanup.tickets.undo(col, args["ticket"]), None
        if command == "emptyCardCheck":
            return empty_card_cleanup.preview(col)
        if command == "repairDatabase":
            return repair_database(col, folder)
        raise ValueError("Unknown collection check.")

    def done(result):
        if mw.col is not current:
            reply(error="The active profile changed.")
            return
        if command in ("deleteEmptyCards", "undoEmptyCardCleanup"):
            changes, receipt = result
            on_op_finished(mw, changes, None)
            reply(receipt)
            return
        if is_media:
            checked, result = result
            gui_hooks.media_check_did_finish(checked)
        if is_media or command == "repairDatabase":
            mw.reset()
        reply(result)

    op = QueryOp(parent=mw, op=run, success=done).failure(lambda error: reply(error=error))
    if command not in ("emptyCardCheck", "deleteEmptyCards", "undoEmptyCardCleanup"):
        op = op.with_progress()
    op.run_in_background()
