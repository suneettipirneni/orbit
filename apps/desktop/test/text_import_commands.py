"""Apply staged notes on the active collection and serve legacy package dialogs."""
from pathlib import Path
from uuid import uuid4

import anki.lang
from aqt import gui_hooks
from aqt.import_export.importing import (
    ApkgImporter, ColpkgImporter, CsvImporter, MnemosyneImporter, get_file_path,
)
from aqt.operations import QueryOp, on_op_finished
from open_package import open_package
from text_import import apply_mapped_notes, result_rows


class TextImports:
    def __init__(self):
        # The active backend keeps its startup language until Anki restarts.
        self.language = anki.lang.current_lang
        self.choosing = False
        self.clear()
        gui_hooks.profile_will_close.append(self.clear)
        gui_hooks.collection_will_temporarily_close.append(self.clear)
        gui_hooks.collection_did_temporarily_close.append(self.clear)
        gui_hooks.collection_did_load.append(self.clear)

    def clear(self, *_):
        self.collection = None
        self.collection_id = None
        self.package_logs = {}

    def identity(self, col):
        if self.collection is not col:
            self.clear()
            self.collection = col
            self.collection_id = uuid4().hex
        return self.collection_id

    def require_current(self, mw, args):
        if mw.pm.name != args["profile"] or self.identity(mw.col) != args["collectionId"]:
            raise ValueError("The open collection changed. Choose the file again.")

    def dispatch(self, mw, command, args, reply, prompts):
        if command == "chooseTransferImport":
            self.choose(mw, reply, prompts)
        elif command == "importRows":
            token = args["token"]
            if token not in self.package_logs or self.package_logs[token][0] is not mw.col:
                raise ValueError("These import results expired.")
            reply(result_rows(self.package_logs[token][1], args["group"], args["offset"]))
        else:
            self.require_current(mw, args)
            if command == "verifyImportCollection":
                reply()
            elif command == "applyMappedNotes":
                self.commit(mw, args, reply)

    def choose(self, mw, reply, prompts):
        if self.choosing:
            raise ValueError("An import operation is already running.")
        current, profile = mw.col, mw.pm.name
        collection_id = self.identity(current)
        self.choosing = True
        try:
            chosen = get_file_path(mw)
        finally:
            self.choosing = False
        if not chosen:
            reply(None)
            return
        self.require_current(mw, {"profile": profile, "collectionId": collection_id})
        path = Path(chosen)
        name = path.name.lower()
        if ColpkgImporter.can_import(name):
            open_package(mw, str(path), reply, prompts, self)
        elif any(reader.can_import(name) for reader in (CsvImporter, ApkgImporter, MnemosyneImporter)):
            reply({"profile": profile, "collectionId": collection_id, "path": str(path)})
        else:
            raise ValueError("Choose a supported deck package or Mnemosyne database.")

    def commit(self, mw, args, reply):
        current = mw.col

        def apply(col):
            if col is not current or self.collection_id != args["collectionId"]:
                raise ValueError("The open collection changed. Choose the file again.")
            return apply_mapped_notes(col, args["path"], args["typeId"], args["fields"],
                                      args["deckId"], args["logPath"])

        def done(outcome):
            changes, receipt = outcome
            if mw.col is current and self.collection_id == args["collectionId"]:
                on_op_finished(mw, changes, None)
            reply(receipt)

        QueryOp(parent=mw, op=apply, success=done).failure(lambda err: reply(error=err)).run_in_background()
