"""Access to the profile currently held open by the compatibility service."""
from pathlib import Path
from aqt import gui_hooks
from aqt.operations import QueryOp
from deck_package import offer_import


def transfer_command(mw, command, args, reply, prompts, imports):
    profile = mw.pm.name
    if command == "transferContext":
        reply(dict(language=imports.language, profile=profile, folder=mw.pm.profileFolder(), collectionId=imports.identity(mw.col),
                   currentDeckId=mw.col.decks.current()["id"], importDirectory=mw.pm.profile.get("importDirectory", ""),
                   exportDirectory=mw.pm.profile.get("exportDirectory", "")))
        return
    expected = args["profile"]
    if expected != profile:
        raise ValueError("The open profile changed. Choose the file again.")
    if command == "releaseCollectionForImport":
        imports.require_current(mw, args)
        current = mw.col
        def release(_):
            if mw.col is not current:
                reply(error="The open collection changed.")
                return
            mw.unloadCollection(lambda: reply())
        if args["backup"]:
            release(None)
        else:
            QueryOp(parent=mw, op=lambda _: mw.create_backup_now(), success=release).failure(lambda e: reply(error=e)).run_in_background()
    elif command == "chooseExportPath":
        from aqt.qt import QApplication
        from aqt.utils import getSaveFile
        imports.require_current(mw, args)
        selected = getSaveFile(QApplication.activeWindow() or mw, "Export", "export",
                               args["label"], "." + args["extension"], args["suggested"])
        imports.require_current(mw, args)
        reply(selected or None)
    elif command == "rememberTransferDirectory":
        mw.pm.profile[args["kind"] + "Directory"] = args["directory"]
        reply()
    elif command == "confirmTransfer":
        imports.require_current(mw, args)
        prompts.ask(args["title"], args["message"], args["action"], reply)
    elif command == "importPreparedFile":
        imports.require_current(mw, args)
        offer_import(mw, Path(args["path"]), prompts, imports, reply,
                     mnemosyne=args["kind"] == "mnemosyne", preview=args)


def resume_collection(mw, profile, restored_backup=False):
    if mw.pm.name != profile or mw.col:
        raise ValueError("The active collection changed during import.")
    # The caller rolls back a failed install. Keep error handling in Orbit so
    # Anki does not enter its profile manager while the original files are staged.
    previous = mw.restoring_backup
    try:
        mw.restoring_backup = restored_backup or previous
        mw._loadCollection()
        mw.update_undo_actions()
        mw.apply_collection_options()
        mw.moveToState("deckBrowser")
        gui_hooks.collection_did_load(mw.col)
    except Exception:
        mw.restoring_backup = previous
        try:
            mw.backend.close_collection(downgrade_to_schema11=False)
        finally:
            mw.col = None
        raise
