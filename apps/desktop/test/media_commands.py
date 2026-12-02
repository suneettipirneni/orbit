from aqt.operations import QueryOp
from aqt.qt import QApplication, QFileDialog
from media_source import media_usage_context


def dispatch_media(mw, command, args, reply, imports):
    current = mw.col
    if args["profile"] != mw.pm.name:
        raise ValueError("Reopen media in the current profile.")
    if command == "chooseMediaFile":
        # This picker is used by the Qt compatibility harness. Electron owns its native picker.
        imports.require_current(mw, args)
        name = args.get("name")
        title = f"Replace {name}" if name else "Add media file"
        selected, _ = QFileDialog.getOpenFileName(QApplication.activeWindow() or mw, title)
        imports.require_current(mw, args)
        reply(selected or None)
        return

    imports.require_current(mw, args)
    def run(col):
        if col is not current or imports.collection_id != args["collectionId"]:
            raise ValueError("The open collection changed.")
        return media_usage_context(col)

    QueryOp(parent=mw, op=run, success=reply).failure(lambda e: reply(error=e)).run_in_background()
